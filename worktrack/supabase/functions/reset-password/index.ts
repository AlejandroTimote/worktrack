import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function generateTempPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes).map((b) => chars[b % chars.length]).join('')
}

async function sendPasswordResetEmail(to: string, nombre: string, password: string): Promise<string | null> {
  const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
  const FROM_EMAIL     = Deno.env.get('RESEND_FROM_EMAIL') ?? 'WorkTrack <onboarding@resend.dev>'
  const APP_URL        = Deno.env.get('APP_URL') ?? 'http://localhost:5173'

  if (!RESEND_API_KEY) return 'RESEND_API_KEY no configurada'

  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#f9fafb;border-radius:12px">
      <h2 style="color:#1e293b;margin-bottom:4px">Restablecimiento de contraseña — WorkTrack</h2>
      <p style="color:#64748b;margin-top:0">Hola <strong>${nombre}</strong>, tu contraseña ha sido restablecida por un administrador.</p>

      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:24px 0">
        <p style="margin:0 0 8px;color:#64748b;font-size:14px">Tus nuevas credenciales de acceso:</p>
        <p style="margin:4px 0;font-size:15px"><strong>Usuario:</strong> ${to}</p>
        <p style="margin:4px 0;font-size:15px"><strong>Contraseña temporal:</strong>
          <code style="background:#f1f5f9;padding:2px 8px;border-radius:4px;font-size:16px;letter-spacing:1px">${password}</code>
        </p>
      </div>

      <p style="color:#64748b;font-size:14px">
        Al iniciar sesión se te pedirá cambiar la contraseña por una personal.
      </p>

      <a href="${APP_URL}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:8px">
        Iniciar sesión →
      </a>

      <p style="color:#94a3b8;font-size:12px;margin-top:24px">
        Si no esperabas este correo, contacta a tu administrador.
      </p>
    </div>
  `

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM_EMAIL, to: [to], subject: 'WorkTrack — nueva contraseña temporal', html }),
  })

  if (!res.ok) {
    const body = await res.text()
    return `Resend error ${res.status}: ${body}`
  }
  return null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Sin autorización' }, 401)

    const SUPABASE_URL              = Deno.env.get('SUPABASE_URL')!
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    // Verificar caller
    const jwt = authHeader.replace('Bearer ', '')
    const { data: { user: caller }, error: authErr } = await supabaseAdmin.auth.getUser(jwt)
    if (authErr || !caller) return json({ error: 'Token inválido' }, 401)

    const { data: callerProfile } = await supabaseAdmin
      .from('perfiles')
      .select('rol, empresa_id, es_super_admin')
      .eq('id', caller.id)
      .single()

    const isSuperAdmin = callerProfile?.es_super_admin === true
    const isAdmin      = callerProfile?.rol === 'admin'
    if (!isSuperAdmin && !isAdmin) return json({ error: 'Sin permisos' }, 403)

    const { empleado_id } = await req.json()
    if (!empleado_id) return json({ error: 'empleado_id requerido' }, 400)

    // Obtener datos del empleado
    const { data: empProfile, error: empErr } = await supabaseAdmin
      .from('perfiles')
      .select('email, nombre_completo, empresa_id')
      .eq('id', empleado_id)
      .single()

    if (empErr || !empProfile) return json({ error: 'Empleado no encontrado' }, 404)

    // Admin solo puede resetear claves de su empresa
    if (isAdmin && !isSuperAdmin && empProfile.empresa_id !== callerProfile?.empresa_id) {
      return json({ error: 'Sin permisos para este empleado' }, 403)
    }

    // Generar nueva contraseña temporal
    const tempPassword = generateTempPassword()

    // Actualizar contraseña en Auth
    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(empleado_id, {
      password: tempPassword,
    })
    if (updateErr) return json({ error: 'No se pudo actualizar la contraseña: ' + updateErr.message }, 500)

    // Marcar que debe cambiar clave
    await supabaseAdmin
      .from('perfiles')
      .update({ debe_cambiar_clave: true })
      .eq('id', empleado_id)

    // Enviar email (awaited para reportar errores)
    const emailError = await sendPasswordResetEmail(empProfile.email, empProfile.nombre_completo, tempPassword)

    return json({
      ok: true,
      email_enviado: emailError === null,
      email_error: emailError ?? undefined,
    }, 200)

  } catch (e) {
    console.error('Unhandled error:', e)
    return json({ error: 'Error interno' }, 500)
  }
})

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
