/**
 * attendanceStore.ts
 * ------------------
 * Store Zustand para gestión de asistencia (fichajes).
 * Centraliza la comunicación con las Edge Functions check-in y check-out,
 * y la consulta del historial de registros de asistencia.
 *
 * Patrón de seguridad:
 * - getAuthHeader() obtiene el JWT activo; lanza error si no hay sesión.
 * - Las Edge Functions validan el JWT de nuevo en servidor (no se fía del cliente).
 * - Los registros son inmutables (solo INSERT permitido por RLS).
 *
 * Conexiones:
 * - ClockPage.tsx         → llama a checkIn() / checkOut() con coordenadas GPS.
 * - AttendancePage.tsx    → llama a fetchLogs() con filtros de fecha/empleado.
 * - Edge Function check-in  → valida horario, zonas GPS, fraude, rate limit.
 * - Edge Function check-out → calcula horas trabajadas, registra salida.
 * - lib/geolocation.ts    → provee las coordenadas que se pasan a checkIn/checkOut.
 */

import { create } from 'zustand'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { Database } from '../types/supabase'

type RegistroAsistencia = Database['public']['Tables']['registros_asistencia']['Row']

/** Payload enviado a las Edge Functions check-in y check-out */
interface CheckPayload {
  lat?: number | null
  lng?: number | null
  accuracy_meters?: number | null
  device_id?: string | null
  /** true si el usuario pasó la verificación biométrica (lib/biometric.ts) */
  biometric_verified?: boolean
}

/** Respuesta de las Edge Functions check-in y check-out */
interface CheckResponse {
  id: string
  /** Timestamp generado por el servidor (inmutable, fuente de verdad) */
  timestamp_servidor: string
  puntuacion_fraude: number
  dentro_zona: boolean | null
  /** true si puntuacion_fraude > 50 → el fichaje está marcado para revisión */
  flagged: boolean
  turno?: { nombre: string; hora_fin: string }
  /** Solo en check-out: horas trabajadas desde la última entrada */
  horas_trabajadas?: number
}

/** Filtros para la consulta de historial de asistencia */
interface Filters {
  dateFrom?: string
  dateTo?: string
  employeeId?: string
  /** Si true, solo retorna fichajes con puntuacion_fraude > 50 */
  onlyFlagged?: boolean
  companyId?: string
}

type AttendanceStatus = 'checked_in' | 'checked_out' | 'unknown'

interface AttendanceState {
  /** Historial de fichajes cargado por fetchLogs() */
  logs: RegistroAsistencia[]
  /** Estado actual del empleado hoy (derivado del último registro del día) */
  todayStatus: AttendanceStatus
  loading: boolean
  error: string | null

  fetchLogs: (filters?: Filters) => Promise<void>
  fetchTodayStatus: () => Promise<void>
  checkIn: (payload: CheckPayload) => Promise<CheckResponse>
  checkOut: (payload: CheckPayload) => Promise<CheckResponse>
}

/**
 * Obtiene el JWT del usuario activo para incluirlo en llamadas a Edge Functions.
 * Las Edge Functions requieren el header 'authorization: Bearer <token>' para
 * identificar al usuario y verificar su empresa via RLS.
 * Lanza error si no hay sesión activa (protege contra race conditions al cerrar sesión).
 */
async function getAuthHeader(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sesión expirada. Por favor inicia sesión de nuevo.')
  return `Bearer ${token}`
}

/** Extrae el mensaje de error real de una respuesta de Edge Function. */
async function extractFnError(error: { message: string } | null): Promise<string> {
  if (!error) return 'Error desconocido'
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json()
      if (body?.error) return body.error
    } catch { /* ignorar errores de parsing */ }
  }
  return error.message
}

export const useAttendanceStore = create<AttendanceState>((set) => ({
  logs: [],
  todayStatus: 'unknown',
  loading: false,
  error: null,

  /**
   * Carga el historial de fichajes con filtros opcionales.
   * Join con perfiles para obtener el nombre del empleado y departamento.
   * RLS garantiza que admins ven toda su empresa, supervisores solo su dpto,
   * y empleados solo sus propios registros.
   *
   * Límite: 500 registros (paginar en el futuro si crece el dataset).
   */
  fetchLogs: async (filters = {}) => {
    set({ loading: true, error: null })

    let query = supabase
      .from('registros_asistencia')
      .select('*, perfiles:empleado_id (nombre_completo, departamento_id)')
      .order('timestamp_servidor', { ascending: false })

    if (filters.dateFrom)   query = query.gte('timestamp_servidor', filters.dateFrom + 'T00:00:00Z')
    if (filters.dateTo)     query = query.lte('timestamp_servidor', filters.dateTo + 'T23:59:59Z')
    if (filters.employeeId) query = query.eq('empleado_id', filters.employeeId)
    if (filters.onlyFlagged) query = query.gt('puntuacion_fraude', 50)

    const { data, error } = await query.limit(500)

    if (error) { set({ error: error.message, loading: false }); return }
    set({ logs: (data ?? []) as unknown as RegistroAsistencia[], loading: false })
  },

  /**
   * Determina si el empleado ya fichó hoy (entrada) o no (unknown/checked_out).
   * Consulta solo el último registro del día actual del empleado autenticado.
   * RLS filtra automáticamente por empleado_id = auth.uid() para empleados.
   * Llamado por ClockPage.tsx en el mount para mostrar el estado inicial.
   */
  fetchTodayStatus: async () => {
    const today = new Date().toISOString().split('T')[0]
    const { data } = await supabase
      .from('registros_asistencia')
      .select('tipo')
      .gte('timestamp_servidor', today + 'T00:00:00Z')
      .order('timestamp_servidor', { ascending: false })
      .limit(1)

    const last = data?.[0]
    set({
      todayStatus: last
        ? (last.tipo === 'entrada' ? 'checked_in' : 'checked_out')
        : 'unknown',
    })
  },

  /**
   * Registra la entrada del empleado llamando a la Edge Function check-in.
   * La Edge Function ejecuta: rate limit → shift check → duplicate check →
   * calcFraudScore() → INSERT en registros_asistencia → notificación si fraudulento.
   *
   * El payload incluye: coordenadas GPS, device_id (fingerprint), biometric_verified.
   * El timestamp_servidor lo genera la Edge Function con now() (no editable).
   * Actualiza todayStatus a 'checked_in' tras un registro exitoso.
   *
   * @throws Error con mensaje legible si la validación falla en servidor
   */
  checkIn: async (payload) => {
    const authHeader = await getAuthHeader()
    const res = await supabase.functions.invoke('check-in', {
      body: {
        ...payload,
        user_agent: navigator.userAgent,
        client_timestamp: new Date().toISOString(),
        tz_offset: new Date().getTimezoneOffset(),
      },
      headers: { authorization: authHeader },
    })

    if (res.error) throw new Error(await extractFnError(res.error))
    if (res.data?.error) throw new Error(res.data.error)

    set({ todayStatus: 'checked_in' })
    return res.data as CheckResponse
  },

  /**
   * Registra la salida del empleado llamando a la Edge Function check-out.
   * Verifica que exista una entrada previa abierta antes de registrar.
   * Calcula y devuelve horas_trabajadas (diferencia entre entrada y salida).
   * Actualiza todayStatus a 'checked_out' tras un registro exitoso.
   *
   * @throws Error si no hay entrada abierta o si el rate limit lo bloquea
   */
  checkOut: async (payload) => {
    const authHeader = await getAuthHeader()
    const res = await supabase.functions.invoke('check-out', {
      body: {
        ...payload,
        user_agent: navigator.userAgent,
        client_timestamp: new Date().toISOString(),
        tz_offset: new Date().getTimezoneOffset(),
      },
      headers: { authorization: authHeader },
    })

    if (res.error) throw new Error(await extractFnError(res.error))
    if (res.data?.error) throw new Error(res.data.error)

    set({ todayStatus: 'checked_out' })
    return res.data as CheckResponse
  },
}))
