import { useEffect, useState, useCallback } from 'react'
import { useAttendanceStore } from '../../stores/attendanceStore'
import { useAuthStore } from '../../stores/authStore'
import { getDeviceId } from '../../lib/deviceId'
import { getCurrentPosition, requestPermissions, type GeoPosition } from '../../lib/geolocation'
import { authenticate, checkBiometricAvailability, type BiometricStatus } from '../../lib/biometric'
import { Button } from '../../components/ui/Button'
import { formatTime } from '../../utils/formatters'

interface GpsState {
  position: GeoPosition | null
  error: string | null
  loading: boolean
}

interface LastResult {
  timestamp_servidor: string
  dentro_zona: boolean | null
  flagged: boolean
  tipo: 'entrada' | 'salida'
  horas_trabajadas?: number
}

export function ClockPage() {
  const { user } = useAuthStore()
  const { todayStatus, fetchTodayStatus, checkIn, checkOut } = useAttendanceStore()
  const [gps, setGps] = useState<GpsState>({ position: null, error: null, loading: false })
  const [biometric, setBiometric] = useState<BiometricStatus>({ available: false, type: 'none' })
  const [actionLoading, setActionLoading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [lastResult, setLastResult] = useState<LastResult | null>(null)
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    fetchTodayStatus()
    initPermissions()
    checkBiometricAvailability().then(setBiometric)
    const tick = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(tick)
  }, [])

  async function initPermissions() {
    await requestPermissions()
    fetchGps()
  }

  const fetchGps = useCallback(async () => {
    setGps((g) => ({ ...g, loading: true, error: null }))
    try {
      const position = await getCurrentPosition()
      setGps({ position, error: null, loading: false })
    } catch (err) {
      setGps({
        position: null,
        loading: false,
        error: err instanceof Error ? err.message : 'Error al obtener ubicación.',
      })
    }
  }, [])

  async function handleAction() {
    setActionError(null)

    if (gps.loading) { setActionError('Espera a que se obtenga tu ubicación.'); return }
    if (gps.error) { setActionError('No se puede fichar sin ubicación GPS. ' + gps.error); return }
    if (!gps.position) { fetchGps(); setActionError('Obteniendo tu ubicación. Inténtalo en unos segundos.'); return }

    // Autenticación biométrica (solo en dispositivos nativos con biometría)
    let biometricVerified = false
    try {
      biometricVerified = await authenticate('Confirma tu identidad para registrar el fichaje')
    } catch (err) {
      setActionError('Verificación biométrica cancelada o fallida. Inténtalo de nuevo.')
      return
    }

    setActionLoading(true)
    const device_id = getDeviceId()

    try {
      const payload = {
        lat: gps.position.lat,
        lng: gps.position.lng,
        accuracy_meters: gps.position.accuracy,
        device_id,
        biometric_verified: biometricVerified,
      }

      if (todayStatus !== 'checked_in') {
        const res = await checkIn(payload)
        setLastResult({ ...res, tipo: 'entrada' })
      } else {
        const res = await checkOut(payload)
        setLastResult({ ...res, tipo: 'salida' })
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error al registrar el fichaje.')
    } finally {
      setActionLoading(false)
    }
  }

  const isCheckedIn = todayStatus === 'checked_in'
  const statusColor = isCheckedIn ? 'text-success-600' : 'text-gray-400'
  const statusLabel =
    todayStatus === 'unknown' ? 'Sin fichar hoy' :
    isCheckedIn ? 'Estás en tu turno' : 'Jornada finalizada'

  return (
    <div className="min-h-screen p-6 flex flex-col items-center justify-center bg-gray-50">
      <div className="w-full max-w-sm flex flex-col items-center gap-6">

        {/* Reloj */}
        <div className="text-center">
          <p className="text-5xl font-mono font-bold text-gray-900 tabular-nums">
            {now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </p>
          <p className="text-sm text-gray-400 mt-1 capitalize">
            {now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>

        {/* Estado actual */}
        <div className={`flex items-center gap-2 font-semibold text-lg ${statusColor}`}>
          <span className={`w-3 h-3 rounded-full ${isCheckedIn ? 'bg-success-500 animate-pulse' : 'bg-gray-300'}`} />
          {statusLabel}
        </div>

        {/* Resultado del último fichaje */}
        {lastResult && (
          <div className={`w-full rounded-xl p-4 text-sm ${
            lastResult.flagged ? 'bg-warning-50 border border-warning-200' : 'bg-success-50 border border-success-200'
          }`}>
            <p className={`font-semibold ${lastResult.flagged ? 'text-warning-700' : 'text-success-700'}`}>
              {lastResult.tipo === 'entrada' ? '✓ Entrada registrada' : '✓ Salida registrada'}
            </p>
            <p className="text-gray-600 mt-1">
              Hora servidor: <strong>{formatTime(lastResult.timestamp_servidor)}</strong>
            </p>
            {lastResult.dentro_zona !== null && (
              <p className="text-gray-600">
                Ubicación: {lastResult.dentro_zona ? '📍 En zona de trabajo' : '⚠ Fuera del área'}
              </p>
            )}
            {lastResult.horas_trabajadas !== undefined && lastResult.tipo === 'salida' && (
              <p className="text-gray-600">
                Tiempo trabajado: <strong>{Math.floor(lastResult.horas_trabajadas)}h {Math.round((lastResult.horas_trabajadas % 1) * 60)}m</strong>
              </p>
            )}
            {lastResult.flagged && (
              <p className="text-warning-700 mt-2 text-xs">
                Este fichaje ha sido marcado para revisión por tu empresa.
              </p>
            )}
          </div>
        )}

        {/* Estado GPS */}
        {gps.error ? (
          <div className="w-full bg-danger-50 border border-danger-200 rounded-xl p-3 text-sm">
            <p className="text-danger-700 font-medium">Problema de ubicación</p>
            <p className="text-danger-600 mt-1">{gps.error}</p>
            <button onClick={fetchGps} className="text-danger-700 underline text-xs mt-2 font-medium">
              Reintentar
            </button>
          </div>
        ) : gps.loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-400">
            <span className="w-4 h-4 border-2 border-gray-300 border-t-primary-500 rounded-full animate-spin" />
            Obteniendo ubicación...
          </div>
        ) : gps.position ? (
          <p className="text-xs text-gray-400 flex items-center gap-1">
            <span className="text-success-500">●</span>
            GPS activo · Precisión: {Math.round(gps.position.accuracy)} m
          </p>
        ) : null}

        {/* Biometría disponible */}
        {biometric.available && (
          <p className="text-xs text-gray-400 flex items-center gap-1">
            <span>🔐</span>
            Se usará {biometric.type} para verificar tu identidad
          </p>
        )}

        {/* Error de fichaje */}
        {actionError && (
          <div className="w-full bg-danger-50 border border-danger-200 rounded-xl p-4 text-sm">
            <p className="text-danger-700 font-semibold">No se pudo registrar</p>
            <p className="text-danger-600 mt-1">{actionError}</p>
            {actionError.includes('horario') && (
              <p className="text-danger-500 text-xs mt-2">
                Contacta con tu administrador para que te asigne un horario de trabajo.
              </p>
            )}
          </div>
        )}

        {/* Botón principal */}
        <Button
          onClick={handleAction}
          loading={actionLoading || gps.loading}
          size="lg"
          variant={isCheckedIn ? 'danger' : 'primary'}
          className="w-full text-base py-4"
        >
          {isCheckedIn ? '⏹ Registrar salida' : '▶ Registrar entrada'}
        </Button>

        <p className="text-xs text-gray-400 text-center leading-relaxed">
          Hola, <strong>{user?.profile.nombre_completo}</strong>.<br />
          La hora de tu fichaje la registra el servidor automáticamente.
        </p>
      </div>
    </div>
  )
}
