import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { z } from 'https://esm.sh/zod@3'
import { jsonResponse, corsHeaders } from '../_shared/fraud.ts'

const schema = z.object({
  email: z.string().email().toLowerCase().trim(),
  fullName: z.string().min(2).max(100).trim(),
  role: z.enum(['empleado', 'supervisor']),
  departmentId: z.string().uuid().nullable().optional(),
})

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) })
  if (req.method !== 'POST') return jsonResponse({ error: 'Método no permitido' }, 405, origin)

  const authHeader = req.headers.get('authorization')
  if (!authHeader) return jsonResponse({ error: 'No autorizado' }, 401, origin)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  // Verificar que el caller es admin
  const token = authHeader.replace('Bearer ', '')
  const { data: { user }, error: authErr } = await supabase.auth.getUser(token)
  if (authErr || !user) return jsonResponse({ error: 'Token inválido' }, 401, origin)

  const { data: callerProfile } = await supabase
    .from('perfiles')
    .select('empresa_id, rol')
    .eq('id', user.id)
    .single()

  if (!callerProfile || callerProfile.rol !== 'admin') {
    return jsonResponse({ error: 'Solo los administradores pueden invitar empleados.' }, 403, origin)
  }

  let body: z.infer<typeof schema>
  try {
    body = schema.parse(await req.json())
  } catch (e) {
    if (e instanceof z.ZodError) return jsonResponse({ error: 'Datos inválidos', details: e.flatten().fieldErrors }, 400, origin)
    return jsonResponse({ error: 'Datos inválidos' }, 400, origin)
  }

  const { email, fullName, role, departmentId } = body

  // Verificar que el departamento pertenece a la empresa (si se especificó)
  if (departmentId) {
    const { data: dept } = await supabase
      .from('departamentos')
      .select('id')
      .eq('id', departmentId)
      .eq('empresa_id', callerProfile.empresa_id)
      .single()

    if (!dept) return jsonResponse({ error: 'Departamento no encontrado en tu empresa.' }, 400, origin)
  }

  // Invitar usuario — crea auth.user Y envía email de invitación con link de set password
  const { data: inviteData, error: inviteErr } = await supabase.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${Deno.env.get('SITE_URL') ?? 'http://localhost:5173'}/reset-password`,
    data: { full_name: fullName },
  })

  if (inviteErr) {
    if (inviteErr.message.includes('already been registered')) {
      return jsonResponse({ error: 'Ya existe una cuenta con ese email.' }, 409, origin)
    }
    return jsonResponse({ error: inviteErr.message }, 500, origin)
  }

  const newUserId = inviteData.user.id

  // El trigger handle_new_user creó el perfil con placeholder.
  // Actualizamos con service_role: empresa_id, rol, departamento correcto
  const { error: profileErr } = await supabase
    .from('perfiles')
    .update({
      empresa_id: callerProfile.empresa_id,
      nombre_completo: fullName,
      rol: role,
      departamento_id: departmentId ?? null,
      activo: true,
    })
    .eq('id', newUserId)

  if (profileErr) {
    // Rollback: eliminar el usuario de auth
    await supabase.auth.admin.deleteUser(newUserId)
    return jsonResponse({ error: 'No se pudo crear el perfil del empleado.' }, 500, origin)
  }

  return jsonResponse({
    userId: newUserId,
    message: `Invitación enviada a ${email}. El empleado recibirá un correo para configurar su contraseña.`,
  }, 201, origin)
})
