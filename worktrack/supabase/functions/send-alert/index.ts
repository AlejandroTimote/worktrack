/**
 * Edge Function: send-alert
 * -------------------------
 * Envía notificaciones push a usuarios específicos de la empresa.
 * Usa Firebase Cloud Messaging (FCM v1 HTTP API) para Android/iOS.
 *
 * Variables de entorno requeridas (Supabase Secrets):
 *   - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (automáticas)
 *   - FCM_PROJECT_ID: ID del proyecto Firebase
 *   - FCM_SERVICE_ACCOUNT_KEY: JSON del service account (base64 encoded)
 *
 * Llamada desde: AdminDashboard (alertas fraude), check-in Edge Function
 * Relacionado con: tabla tokens_notificacion, tabla registros_asistencia
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { z } from 'https://esm.sh/zod@3'
import { jsonResponse, corsHeaders } from '../_shared/fraud.ts'

// Esquema de validación del payload de entrada
const schema = z.object({
  /** ID del empleado al que se le envía la notificación */
  employee_id: z.string().uuid().optional(),
  /** Enviar a todos los admins de la empresa (para alertas de fraude) */
  notify_admins: z.boolean().optional(),
  /** Título de la notificación push */
  title: z.string().min(1).max(100),
  /** Cuerpo del mensaje */
  body: z.string().min(1).max(300),
  /** Datos adicionales que se entregan a la app (deep link, etc.) */
  data: z.record(z.string()).optional(),
})

/** Obtiene un access token de OAuth2 para la FCM v1 API */
async function getFcmAccessToken(serviceAccountJson: Record<string, unknown>): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = btoa(JSON.stringify({
    iss: serviceAccountJson.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))

  // Firma con la clave privada del service account
  // En Deno, usamos la Web Crypto API
  const signingInput = `${header}.${payload}`
  const privateKey = (serviceAccountJson.private_key as string)
    .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\n/g, '')

  const keyBuffer = Uint8Array.from(atob(privateKey), (c) => c.charCodeAt(0))
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBuffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  )
  const signature = btoa(String.fromCharCode(...new Uint8Array(signatureBuffer)))
  const jwt = `${signingInput}.${signature}`

  // Intercambiar JWT por access token
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  })
  const tokenData = await tokenRes.json() as { access_token: string }
  return tokenData.access_token
}

/**
 * Envía un mensaje FCM a un token específico.
 * @param token  - Token FCM del dispositivo
 * @param title  - Título de la notificación
 * @param body   - Cuerpo del mensaje
 * @param data   - Datos adicionales (opcionales, disponibles en la app)
 * @param accessToken - OAuth2 token de FCM
 * @param projectId   - ID del proyecto Firebase
 */
async function sendFcmMessage(
  token: string,
  title: string,
  body: string,
  data: Record<string, string> = {},
  accessToken: string,
  projectId: string
): Promise<boolean> {
  const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body },
        data,
        android: {
          priority: 'high',
          notification: { sound: 'default', click_action: 'FLUTTER_NOTIFICATION_CLICK' },
        },
        apns: {
          payload: { aps: { sound: 'default', badge: 1 } },
        },
      },
    }),
  })

  if (!res.ok) {
    const err = await res.json()
    console.error('[send-alert] FCM error:', JSON.stringify(err))
    return false
  }
  return true
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) })
  if (req.method !== 'POST') return jsonResponse({ error: 'Método no permitido' }, 405, origin)

  // La función solo acepta llamadas internas (service_role) o de admins autenticados
  const authHeader = req.headers.get('authorization')
  if (!authHeader) return jsonResponse({ error: 'No autorizado' }, 401, origin)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  // Verificar autenticación y rol del caller
  const token = authHeader.replace('Bearer ', '')
  const { data: { user }, error: authErr } = await supabase.auth.getUser(token)
  if (authErr || !user) return jsonResponse({ error: 'Token inválido' }, 401, origin)

  const { data: callerProfile } = await supabase
    .from('perfiles')
    .select('empresa_id, rol, es_super_admin')
    .eq('id', user.id)
    .single()

  if (!callerProfile || (callerProfile.rol !== 'admin' && !callerProfile.es_super_admin)) {
    return jsonResponse({ error: 'Solo los administradores pueden enviar alertas.' }, 403, origin)
  }

  // Validar payload
  let body: z.infer<typeof schema>
  try {
    body = schema.parse(await req.json())
  } catch (e) {
    if (e instanceof z.ZodError) return jsonResponse({ error: 'Datos inválidos', details: e.flatten().fieldErrors }, 400, origin)
    return jsonResponse({ error: 'Datos inválidos' }, 400, origin)
  }

  // Determinar a qué usuarios enviar la notificación
  let targetUserIds: string[] = []

  if (body.employee_id) {
    // Enviar al empleado específico (verificar que pertenece a la misma empresa)
    const { data: empProfile } = await supabase
      .from('perfiles')
      .select('id, empresa_id')
      .eq('id', body.employee_id)
      .eq('empresa_id', callerProfile.empresa_id)
      .single()

    if (!empProfile) return jsonResponse({ error: 'Empleado no encontrado en esta empresa.' }, 404, origin)
    targetUserIds = [empProfile.id]
  } else if (body.notify_admins) {
    // Notificar a todos los admins de la empresa (para alertas de fraude)
    const { data: admins } = await supabase
      .from('perfiles')
      .select('id')
      .eq('empresa_id', callerProfile.empresa_id)
      .eq('rol', 'admin')
      .eq('activo', true)

    targetUserIds = (admins ?? []).map((a) => a.id)
  }

  if (targetUserIds.length === 0) {
    return jsonResponse({ ok: true, sent: 0, message: 'Sin destinatarios.' }, 200, origin)
  }

  // Obtener tokens push de los destinatarios
  const { data: tokens } = await supabase
    .from('tokens_notificacion')
    .select('token, plataforma, usuario_id')
    .in('usuario_id', targetUserIds)

  if (!tokens || tokens.length === 0) {
    return jsonResponse({ ok: true, sent: 0, message: 'Ningún destinatario tiene token registrado.' }, 200, origin)
  }

  // Verificar configuración FCM
  const fcmProjectId = Deno.env.get('FCM_PROJECT_ID')
  const fcmServiceAccountB64 = Deno.env.get('FCM_SERVICE_ACCOUNT_KEY')

  if (!fcmProjectId || !fcmServiceAccountB64) {
    // En desarrollo sin FCM configurado, registrar y retornar OK
    console.warn('[send-alert] FCM no configurado. Tokens encontrados:', tokens.length)
    return jsonResponse({ ok: true, sent: 0, message: 'FCM no configurado (modo desarrollo).' }, 200, origin)
  }

  const serviceAccount = JSON.parse(atob(fcmServiceAccountB64)) as Record<string, unknown>
  const accessToken = await getFcmAccessToken(serviceAccount)

  // Enviar a cada token (Android/iOS via FCM)
  const data = body.data ?? {}
  const results = await Promise.allSettled(
    tokens
      .filter((t) => t.plataforma !== 'web') // Web Push requiere VAPID (implementación separada)
      .map((t) => sendFcmMessage(t.token, body.title, body.body, data, accessToken, fcmProjectId))
  )

  const sent = results.filter((r) => r.status === 'fulfilled' && r.value === true).length

  return jsonResponse({ ok: true, sent, total: tokens.length }, 200, origin)
})
