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
  // getTimezoneOffset() = UTC - local (minutes). Colombia UTC-5 → 300. UTC+5 → -300.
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

  // 1. Verificar JWT
  const token = authHeader.replace('Bearer ', '')
  const { data: { user }, error: authErr } = await supabase.auth.getUser(token)
  if (authErr || !user) return jsonResponse({ error: 'Token inválido o expirado.' }, 401)

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip')
    ?? 'unknown'

  // 2. Rate limiting: máx 5 entradas por hora por usuario, máx 20 por IP
  const { data: userRateOk } = await supabase.rpc('check_and_record_rate_limit', {
    p_key: `user:${user.id}`,
    p_action: 'entrada',
    p_max: 5,
    p_window: 60,
  })
  if (!userRateOk) {
    return jsonResponse({ error: 'Demasiados intentos. Espera antes de intentarlo de nuevo.', code: 'RATE_LIMITED' }, 429)
  }

  const { data: ipRateOk } = await supabase.rpc('check_and_record_rate_limit', {
    p_key: `ip:${ip}`,
    p_action: 'entrada',
    p_max: 20,
    p_window: 60,
  })
  if (!ipRateOk) {
    return jsonResponse({ error: 'Demasiadas solicitudes desde tu red.', code: 'RATE_LIMITED_IP' }, 429)
  }

  // 3. Validar body
  let body: z.infer<typeof schema>
  try {
    body = schema.parse(await req.json())
  } catch {
    return jsonResponse({ error: 'Datos inválidos' }, 400)
  }

  const { lat = null, lng = null, accuracy_meters = null, client_timestamp = null, device_id = null, user_agent = null } = body
  const serverNow = new Date()

  // 4. Cargar perfil del empleado
  const { data: profile } = await supabase
    .from('perfiles')
    .select('id, empresa_id, activo, huella_dispositivo, nombre_completo')
    .eq('id', user.id)
    .single()

  if (!profile) return jsonResponse({ error: 'Perfil no encontrado.' }, 404)
  if (!profile.activo) return jsonResponse({ error: 'Tu cuenta está desactivada. Contacta con tu empresa.' }, 403)

  // 5. Verificar turno activo — BLOQUEO DURO
  // localNow: hora del servidor ajustada al timezone del cliente para comparar con horarios locales
  const tzOffset = body.tz_offset ?? 0  // (UTC - local) en minutos; Colombia UTC-5 → 300
  const localNow = new Date(serverNow.getTime() - tzOffset * 60_000)
  const today = localNow.toISOString().split('T')[0]
  const todayDow = localNow.getUTCDay()
  const nowLocalMinutes = localNow.getUTCHours() * 60 + localNow.getUTCMinutes()

  const { data: shiftRows } = await supabase.rpc('get_active_shift', {
    p_empleado_id: user.id,
    p_fecha: today,
  })

  if (!shiftRows || shiftRows.length === 0) {
    return jsonResponse({
      error: 'No tienes un horario asignado. Contacta con tu administrador.',
      code: 'NO_SHIFT',
    }, 403)
  }

  // Filtrar turnos que incluyen el día de hoy
  type ShiftRow = { turno_id: string; nombre_turno: string; hora_inicio: string; hora_fin: string; tolerancia_minutos: number; dias_semana: number[] }
  const todayShifts = (shiftRows as ShiftRow[]).filter((s) => {
    const days = Array.isArray(s.dias_semana) ? s.dias_semana.map(Number) : []
    return days.includes(todayDow)
  })

  if (todayShifts.length === 0) {
    return jsonResponse({
      error: 'Hoy no es un día laborable según tu horario asignado.',
      code: 'NOT_WORKDAY',
    }, 403)
  }

  // Aceptar si CUALQUIER turno del día cubre el momento actual.
  // Maneja turnos que cruzan medianoche (ej. 18:00–01:00):
  //   si winEnd < winStart, la ventana válida es: >= winStart OR <= winEnd
  const activeShift = todayShifts.find((s) => {
    const [sH, sM] = (s.hora_inicio as string).split(':').map(Number)
    const [eH, eM] = (s.hora_fin   as string).split(':').map(Number)
    const winStart = sH * 60 + sM - (Number(s.tolerancia_minutos) || 10)
    const winEnd   = eH * 60 + eM + 30
    if (winEnd >= winStart) {
      // Turno normal (sin cruzar medianoche): 08:00–17:00
      return nowLocalMinutes >= winStart && nowLocalMinutes <= winEnd
    } else {
      // Turno nocturno que cruza medianoche: 18:00–01:00
      return nowLocalMinutes >= winStart || nowLocalMinutes <= winEnd
    }
  })

  if (!activeShift) {
    const shiftsStr = todayShifts
      .map((s) => `${s.hora_inicio.slice(0, 5)}–${s.hora_fin.slice(0, 5)}`)
      .join(' o ')
    return jsonResponse({
      error: `Fuera del horario permitido. Tus turnos hoy son: ${shiftsStr}.`,
      code: 'OUTSIDE_WINDOW',
    }, 403)
  }

  const shift = activeShift

  // 6. Duplicate check
  const { data: recentLogs } = await supabase
    .from('registros_asistencia')
    .select('id')
    .eq('empleado_id', user.id)
    .eq('tipo', 'entrada')
    .gte('timestamp_servidor', new Date(serverNow.getTime() - 60_000).toISOString())

  if (recentLogs && recentLogs.length > 0) {
    return jsonResponse({ error: 'Fichaje duplicado. Espera al menos 1 minuto.', code: 'DUPLICATE' }, 409)
  }

  const todayStart = today + 'T00:00:00.000Z'
  const { data: todayLogs } = await supabase
    .from('registros_asistencia')
    .select('tipo')
    .eq('empleado_id', user.id)
    .gte('timestamp_servidor', todayStart)
    .order('timestamp_servidor', { ascending: false })
    .limit(1)

  if (todayLogs?.[0]?.tipo === 'entrada') {
    return jsonResponse({
      error: 'Ya tienes una entrada registrada hoy. Registra tu salida primero.',
      code: 'MISSING_CHECKOUT',
    }, 409)
  }

  // 7. Cargar zonas GPS y último registro
  const [{ data: zonas }, { data: lastLogRows }] = await Promise.all([
    supabase.from('zonas_gps').select('id, latitud, longitud, radio_metros').eq('empresa_id', profile.empresa_id).eq('activo', true),
    supabase.rpc('get_last_attendance', { p_empleado_id: user.id }),
  ])

  // 8. Calcular puntuacion_fraude
  const fraud = calcFraudScore({
    lat: lat ?? null,
    lng: lng ?? null,
    accuracyMeters: accuracy_meters ?? null,
    clientTimestamp: client_timestamp ?? null,
    deviceId: device_id ?? null,
    deviceFingerprint: profile.huella_dispositivo,
    geofences: zonas ?? [],
    lastLog: lastLogRows?.[0] ?? null,
    serverNow,
  })

  // 9. Auto-bloqueo para fraude extremo confirmado
  if (fraud.autoBlock) {
    return jsonResponse({
      error: 'Fichaje bloqueado por actividad sospechosa. Contacta con tu administrador.',
      code: 'FRAUD_BLOCKED',
      reasons: fraud.reasons,
    }, 403)
  }

  // 10. Insertar registro_asistencia
  const { data: newLog, error: insertErr } = await supabase
    .from('registros_asistencia')
    .insert({
      empleado_id: user.id,
      empresa_id: profile.empresa_id,
      tipo: 'entrada',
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
    return jsonResponse({ error: 'No se pudo registrar el fichaje. Inténtalo de nuevo.' }, 500)
  }

  // 11. Registrar huella_dispositivo si era null
  if (!profile.huella_dispositivo && device_id) {
    await supabase.from('perfiles').update({ huella_dispositivo: device_id }).eq('id', user.id)
  }

  // Registrar en auditoría (service_role bypasea RLS)
  try {
    await supabase.from('registros_auditoria').insert({
      usuario_id:    user.id,
      usuario_email: user.email ?? '',
      accion:        'entrada',
      entidad:       'asistencia',
      registro_id:   newLog.id,
      descripcion:   `Entrada registrada${fraud.insideGeofence ? ' ✓ dentro de zona GPS' : ' ⚠ fuera de zona GPS'}${fraud.score > 50 ? ` · Fraude score: ${fraud.score}` : ''}`,
      datos_nuevos: {
        timestamp_servidor: newLog.timestamp_servidor,
        latitud:            lat,
        longitud:           lng,
        precision_metros:   accuracy_meters,
        dentro_zona:        fraud.insideGeofence,
        puntuacion_fraude:  fraud.score,
        razones_fraude:     fraud.reasons,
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
    turno: { nombre: shift.nombre_turno, hora_fin: shift.hora_fin },
  }, 201)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('Unhandled error in check-in:', msg)
    return jsonResponse({ error: `Error interno del servidor: ${msg}` }, 500)
  }
})
