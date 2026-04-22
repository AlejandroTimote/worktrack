import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { z } from 'https://esm.sh/zod@3'
import { calcFraudScore, jsonResponse, corsHeaders } from '../_shared/fraud.ts'

const schema = z.object({
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  accuracy_meters: z.number().positive().nullable().optional(),
  client_timestamp: z.string().datetime().nullable().optional(),
  device_id: z.string().max(200).nullable().optional(),
  user_agent: z.string().max(500).nullable().optional(),
  tz_offset: z.number().int().min(-840).max(840).optional().default(0),
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() })
  if (req.method !== 'POST') return jsonResponse({ error: 'Método no permitido' }, 405)
  try {

  const authHeader = req.headers.get('authorization')
  if (!authHeader) return jsonResponse({ error: 'No autorizado' }, 401)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  const token = authHeader.replace('Bearer ', '')
  const { data: { user }, error: authErr } = await supabase.auth.getUser(token)
  if (authErr || !user) return jsonResponse({ error: 'Token inválido o expirado.' }, 401)

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip')
    ?? 'unknown'

  // Rate limiting: máx 5 salidas por hora
  const { data: rateOk } = await supabase.rpc('check_and_record_rate_limit', {
    p_key: `user:${user.id}`,
    p_action: 'salida',
    p_max: 5,
    p_window: 60,
  })
  if (!rateOk) {
    return jsonResponse({ error: 'Demasiados intentos. Espera antes de intentarlo de nuevo.', code: 'RATE_LIMITED' }, 429)
  }

  let body: z.infer<typeof schema>
  try {
    body = schema.parse(await req.json())
  } catch {
    return jsonResponse({ error: 'Datos inválidos' }, 400)
  }

  const { lat = null, lng = null, accuracy_meters = null, client_timestamp = null, device_id = null, user_agent = null } = body
  const serverNow = new Date()

  const { data: profile } = await supabase
    .from('perfiles')
    .select('id, empresa_id, activo, huella_dispositivo')
    .eq('id', user.id)
    .single()

  if (!profile) return jsonResponse({ error: 'Perfil no encontrado.' }, 404)
  if (!profile.activo) return jsonResponse({ error: 'Tu cuenta está desactivada.' }, 403)

  // Verificar entrada abierta hoy — usa timezone del cliente igual que check-in
  // para que la "fecha local" coincida entre ambas funciones.
  const tzOffset = body.tz_offset ?? 0
  const localNow = new Date(serverNow.getTime() - tzOffset * 60_000)
  const today = localNow.toISOString().split('T')[0]
  const todayStart = today + 'T00:00:00.000Z'

  const { data: todayLogs } = await supabase
    .from('registros_asistencia')
    .select('tipo, timestamp_servidor, latitud, longitud')
    .eq('empleado_id', user.id)
    .gte('timestamp_servidor', todayStart)
    .order('timestamp_servidor', { ascending: false })
    .limit(3)

  const lastLog = todayLogs?.[0]

  if (!lastLog || lastLog.tipo !== 'entrada') {
    return jsonResponse({
      error: 'No tienes una entrada registrada hoy. Registra tu entrada primero.',
      code: 'MISSING_CHECKIN',
    }, 409)
  }

  // Duplicate check (salida en el último minuto)
  const hasRecentCheckout = (todayLogs ?? []).some(
    (l) =>
      l.tipo === 'salida' &&
      new Date(l.timestamp_servidor as string).getTime() > serverNow.getTime() - 60_000
  )
  if (hasRecentCheckout) {
    return jsonResponse({ error: 'Fichaje duplicado. Espera al menos 1 minuto.', code: 'DUPLICATE' }, 409)
  }

  const { data: zonas } = await supabase
    .from('zonas_gps')
    .select('id, latitud, longitud, radio_metros')
    .eq('empresa_id', profile.empresa_id)
    .eq('activo', true)

  const fraud = calcFraudScore({
    lat: lat ?? null,
    lng: lng ?? null,
    accuracyMeters: accuracy_meters ?? null,
    clientTimestamp: client_timestamp ?? null,
    deviceId: device_id ?? null,
    deviceFingerprint: profile.huella_dispositivo,
    geofences: zonas ?? [],
    lastLog: {
      latitud: lastLog.latitud as number | null,
      longitud: lastLog.longitud as number | null,
      timestamp_servidor: lastLog.timestamp_servidor as string,
    },
    serverNow,
  })

  const { data: newLog, error: insertErr } = await supabase
    .from('registros_asistencia')
    .insert({
      empleado_id: user.id,
      empresa_id: profile.empresa_id,
      tipo: 'salida',
      timestamp_servidor: serverNow.toISOString(),
      timestamp_cliente: client_timestamp ?? null,
      latitud: lat ?? null,
      longitud: lng ?? null,
      precision_metros: accuracy_meters ?? null,
      zona_gps_id: fraud.nearestGeofenceId,
      dentro_zona: fraud.insideGeofence,
      biometria_verificada: false,
      direccion_ip: ip !== 'unknown' ? ip : null,
      id_dispositivo: device_id ?? null,
      agente_usuario: user_agent ?? null,
      puntuacion_fraude: fraud.score,
      razones_fraude: fraud.reasons,
    })
    .select('id, timestamp_servidor, puntuacion_fraude, dentro_zona')
    .single()

  if (insertErr || !newLog) {
    return jsonResponse({ error: 'No se pudo registrar la salida. Inténtalo de nuevo.' }, 500)
  }

  const checkInTime = new Date(lastLog.timestamp_servidor as string)
  const horasWorked = (serverNow.getTime() - checkInTime.getTime()) / 3_600_000

  // Registrar en auditoría
  try {
    await supabase.from('registros_auditoria').insert({
      usuario_id:    user.id,
      usuario_email: user.email ?? '',
      accion:        'salida',
      entidad:       'asistencia',
      registro_id:   newLog.id,
      descripcion:   `Salida registrada · ${Math.round(horasWorked * 100) / 100}h trabajadas${fraud.insideGeofence ? ' ✓ en zona' : ' ⚠ fuera de zona'}`,
      datos_nuevos: {
        timestamp_servidor: newLog.timestamp_servidor,
        latitud:            lat,
        longitud:           lng,
        precision_metros:   accuracy_meters,
        dentro_zona:        fraud.insideGeofence,
        puntuacion_fraude:  fraud.score,
        horas_trabajadas:   Math.round(horasWorked * 100) / 100,
        direccion_ip:       ip,
      },
    })
  } catch { /* auditoría es best-effort, no bloquea el fichaje */ }

  return jsonResponse({
    id: newLog.id,
    timestamp_servidor: newLog.timestamp_servidor,
    puntuacion_fraude: newLog.puntuacion_fraude,
    dentro_zona: newLog.dentro_zona,
    flagged: fraud.score > 50,
    horas_trabajadas: Math.round(horasWorked * 100) / 100,
  }, 201)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('Unhandled error in check-out:', msg)
    return jsonResponse({ error: `Error interno del servidor: ${msg}` }, 500)
  }
})
