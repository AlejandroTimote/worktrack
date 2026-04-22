import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { z } from 'https://esm.sh/zod@3'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const schema = z.object({
  user_id:      z.string().uuid(),
  new_password: z.string().min(8).max(72),
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'Sin header de autorización' }, 401)

  const SUPABASE_URL              = Deno.env.get('SUPABASE_URL')!
  const SUPABASE_ANON_KEY         = Deno.env.get('SUPABASE_ANON_KEY')!
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  const supabaseUser = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authHeader } },
  })

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: { user: caller }, error: authErr } = await supabaseUser.auth.getUser()
  if (authErr || !caller) {
    return json({ error: 'Token inválido: ' + (authErr?.message ?? 'usuario no encontrado') }, 401)
  }

  const { data: callerProfile } = await supabaseAdmin
    .from('perfiles')
    .select('es_super_admin, nombre_completo')
    .eq('id', caller.id)
    .single()

  if (!callerProfile?.es_super_admin) return json({ error: 'Solo el super admin puede resetear contraseñas' }, 403)

  let body: z.infer<typeof schema>
  try {
    body = schema.parse(await req.json())
  } catch {
    return json({ error: 'Datos inválidos' }, 400)
  }

  if (body.user_id === caller.id) return json({ error: 'Usa la opción de cambiar tu propia contraseña' }, 400)

  const { data: targetProfile } = await supabaseAdmin
    .from('perfiles')
    .select('nombre_completo')
    .eq('id', body.user_id)
    .single()

  const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(body.user_id, {
    password: body.new_password,
  })
  if (updateErr) return json({ error: 'Error al cambiar la contraseña: ' + updateErr.message }, 500)

  const { error: flagErr } = await supabaseAdmin
    .from('perfiles')
    .update({ debe_cambiar_clave: true })
    .eq('id', body.user_id)

  if (flagErr) return json({ error: 'Contraseña cambiada pero no se pudo marcar el flag: ' + flagErr.message }, 500)

  await supabaseAdmin.from('registros_auditoria').insert({
    usuario_id:    caller.id,
    usuario_email: caller.email ?? '',
    accion:        'reset_password',
    entidad:       'usuario',
    registro_id:   body.user_id,
    descripcion:   `Contraseña reseteada para '${targetProfile?.nombre_completo ?? body.user_id}' por ${callerProfile.nombre_completo}`,
  }).catch(() => {})

  return json({ ok: true }, 200)
})

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
