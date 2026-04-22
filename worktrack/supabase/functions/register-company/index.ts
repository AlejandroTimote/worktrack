import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { z } from 'https://esm.sh/zod@3'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('SITE_URL') ?? 'http://localhost:5173',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const schema = z.object({
  companyName: z.string().min(2).max(100).trim(),
  fullName: z.string().min(2).max(100).trim(),
  email: z.string().email().toLowerCase().trim(),
  password: z.string().min(8).max(72),
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Método no permitido' }, 405)
  }

  // Usar service_role — NUNCA exponer esta key en el frontend
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  let empresaId: string | null = null

  try {
    const body = await req.json()
    const data = schema.parse(body)

    // 1. Crear empresa — sin tenant aún, no requiere auth
    const { data: empresa, error: empresaErr } = await supabase
      .from('empresas')
      .insert({ nombre: data.companyName, configuracion: {}, plan_suscripcion: 'free' })
      .select('id')
      .single()

    if (empresaErr || !empresa) {
      throw new Error('No se pudo crear la empresa')
    }

    empresaId = empresa.id

    // 2. Crear usuario en Auth — usamos service_role para que el rol sea de confianza
    const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: false, // enviará email de confirmación
      user_metadata: {
        full_name: data.fullName,
        // NO enviamos empresa_id ni rol aquí — el trigger no los necesita
        // El perfil se actualiza en el paso 3
      },
    })

    if (authErr || !authData.user) {
      // Rollback: eliminar empresa creada
      await supabase.from('empresas').delete().eq('id', empresaId)
      throw new Error(authErr?.message ?? 'No se pudo crear el usuario')
    }

    const userId = authData.user.id

    // 3. El trigger ya creó el perfil con rol='empleado'.
    //    Actualizamos con service_role (bypass RLS) para asignar empresa_id y rol='admin'
    const { error: profileErr } = await supabase
      .from('perfiles')
      .update({
        empresa_id: empresaId,
        nombre_completo: data.fullName,
        rol: 'admin',
        email: data.email,
      })
      .eq('id', userId)

    if (profileErr) {
      // Rollback completo
      await supabase.auth.admin.deleteUser(userId)
      await supabase.from('empresas').delete().eq('id', empresaId)
      throw new Error('No se pudo configurar el perfil de administrador')
    }

    return json({
      message: 'Empresa creada correctamente. Revisa tu email para confirmar la cuenta.',
    }, 201)
  } catch (err) {
    if (err instanceof z.ZodError) {
      return json({ error: 'Datos inválidos', details: err.flatten().fieldErrors }, 400)
    }

    // Intento de rollback si ya teníamos empresaId
    if (empresaId) {
      await supabase.from('empresas').delete().eq('id', empresaId).catch(() => {})
    }

    const message = err instanceof Error ? err.message : 'Error interno'
    return json({ error: message }, 500)
  }
})

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
