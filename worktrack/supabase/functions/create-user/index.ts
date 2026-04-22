import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { z } from 'https://esm.sh/zod@3'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const schema = z.object({
  email:           z.string().email().toLowerCase().trim(),
  nombre_completo: z.string().min(2).max(100).trim(),
  rol:             z.enum(['admin', 'supervisor', 'empleado']),
  empresa_id:      z.string().uuid(),
  departamento_id: z.string().uuid().nullable().optional(),
  telefono:        z.string().max(30).nullable().optional(),
})

/** Genera una contraseña temporal legible, sin caracteres ambiguos */
function generateTempPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes).map((b) => chars[b % chars.length]).join('')
}

// Retorna null si OK, o string con el error
async function sendWelcomeEmail(to: string, nombre: string, password: string): Promise<string | null> {
  const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')
  const FROM_EMAIL     = Deno.env.get('RESEND_FROM_EMAIL') ?? 'WorkTrack <onboarding@resend.dev>'
  const APP_URL        = Deno.env.get('APP_URL') ?? 'http://localhost:5173'

  if (!RESEND_API_KEY) {
    console.warn('RESEND_API_KEY no configurada — email no enviado')
    return 'RESEND_API_KEY no configurada en los secrets de Supabase'
  }

  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;background:#f9fafb;border-radius:12px">
      <h2 style="color:#1e293b;margin-bottom:4px">¡Bienvenido/a a WorkTrack!</h2>
      <p style="color:#64748b;margin-top:0">Hola <strong>${nombre}</strong>, tu cuenta ha sido creada.</p>

      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:20px;margin:24px 0">
        <p style="margin:0 0 8px;color:#64748b;font-size:14px">Tus credenciales de acceso:</p>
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
        Si no esperabas este correo, ignóralo.
      </p>
    </div>
  `

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from:    FROM_EMAIL,
      to:      [to],
      subject: 'Bienvenido/a a WorkTrack — tus credenciales de acceso',
      html,
    }),
  })

  if (!res.ok) {
    const body = await res.text()
    console.error('Resend error:', res.status, body)
    return `Resend error ${res.status}: ${body}`
  }
  return null
}

Deno.serve(async (req) => {
  try {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders })
  }
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'Sin header de autorización' }, 401)

  const SUPABASE_URL              = Deno.env.get('SUPABASE_URL')!
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // Verificar caller — pasar JWT explícitamente (con persistSession:false getUser() sin arg no funciona)
  const jwt = authHeader.replace('Bearer ', '')
  const { data: { user: caller }, error: authErr } = await supabaseAdmin.auth.getUser(jwt)
  if (authErr || !caller) return json({ error: 'Token inválido' }, 401)

  // Verificar que el caller es admin de empresa o super admin
  const { data: callerProfile } = await supabaseAdmin
    .from('perfiles')
    .select('rol, empresa_id, es_super_admin')
    .eq('id', caller.id)
    .single()

  const isSuperAdmin = callerProfile?.es_super_admin === true
  const isAdmin      = callerProfile?.rol === 'admin'
  if (!isSuperAdmin && !isAdmin) {
    return json({ error: 'Solo administradores pueden crear empleados' }, 403)
  }

  // Validar body
  let body: z.infer<typeof schema>
  try {
    body = schema.parse(await req.json())
  } catch (err) {
    if (err instanceof z.ZodError) return json({ error: 'Datos inválidos', details: err.flatten().fieldErrors }, 400)
    return json({ error: 'Datos inválidos' }, 400)
  }

  // Admin solo puede crear usuarios de su propia empresa
  if (isAdmin && !isSuperAdmin && body.empresa_id !== callerProfile?.empresa_id) {
    return json({ error: 'Solo puedes crear empleados de tu empresa' }, 403)
  }

  // Admin no puede crear otros admins
  if (isAdmin && !isSuperAdmin && body.rol === 'admin') {
    return json({ error: 'No puedes crear usuarios con rol admin' }, 403)
  }

  // Generar contraseña temporal
  const tempPassword = generateTempPassword()

  // Crear usuario en Auth
  const { data: authData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email:         body.email,
    password:      tempPassword,
    email_confirm: true,
    user_metadata: { full_name: body.nombre_completo },
  })

  if (createErr || !authData.user) {
    return json({ error: createErr?.message ?? 'No se pudo crear el usuario' }, 500)
  }

  const userId = authData.user.id

  // Upsert perfil
  const { error: upsertErr } = await supabaseAdmin
    .from('perfiles')
    .upsert({
      id:                 userId,
      nombre_completo:    body.nombre_completo,
      rol:                body.rol,
      empresa_id:         body.empresa_id,
      departamento_id:    body.departamento_id ?? null,
      telefono:           body.telefono ?? null,
      email:              body.email,
      debe_cambiar_clave: true,
    }, { onConflict: 'id' })

  if (upsertErr) {
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {})
    return json({ error: 'No se pudo configurar el perfil: ' + upsertErr.message }, 500)
  }

  // Enviar email (awaited para reportar si falló)
  const emailError = await sendWelcomeEmail(body.email, body.nombre_completo, tempPassword)

  return json({
    id:            userId,
    email:         body.email,
    email_enviado: emailError === null,
    email_error:   emailError ?? undefined,
  }, 201)
  } catch (e) {
    console.error('Unhandled error:', e)
    return json({ error: 'Error interno del servidor' }, 500)
  }
})

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
