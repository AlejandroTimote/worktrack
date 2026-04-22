import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Badge } from '../../components/ui/Badge'
import { formatDateTime } from '../../utils/formatters'
import type { Database } from '../../types/supabase'

type Log = Database['public']['Tables']['registros_asistencia']['Row'] & {
  perfiles?: { nombre_completo: string } | null
}

interface Alert {
  log: Log
  reasons: string[]
  severity: 'high' | 'medium'
}

function buildAlertReasons(log: Log): string[] {
  const reasons: string[] = []
  if (log.puntuacion_fraude > 70) reasons.push('Puntuación de riesgo muy alta')
  else if (log.puntuacion_fraude > 50) reasons.push('Puntuación de riesgo elevada')
  if (log.dentro_zona === false) reasons.push('Fichaje fuera de la zona GPS configurada')
  if (log.puntuacion_fraude >= 20 && log.biometria_verificada === false) reasons.push('Sin verificación biométrica')
  return reasons
}

export function AlertsPage() {
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [loading, setLoading] = useState(true)
  const [lastRefresh, setLastRefresh] = useState(new Date())

  useEffect(() => {
    loadAlerts()
    const interval = setInterval(loadAlerts, 60_000)
    return () => clearInterval(interval)
  }, [])

  async function loadAlerts() {
    setLoading(true)

    const since = new Date(Date.now() - 48 * 3600_000).toISOString()

    const { data } = await supabase
      .from('registros_asistencia')
      .select('*, perfiles:empleado_id(nombre_completo)')
      .gt('puntuacion_fraude', 50)
      .gte('timestamp_servidor', since)
      .order('timestamp_servidor', { ascending: false })
      .limit(100)

    const raw = (data ?? []) as Log[]

    const built: Alert[] = raw.map((log) => ({
      log,
      reasons: buildAlertReasons(log),
      severity: log.puntuacion_fraude > 70 ? 'high' : 'medium',
    }))

    setAlerts(built)
    setLastRefresh(new Date())
    setLoading(false)
  }

  const high = alerts.filter((a) => a.severity === 'high')
  const medium = alerts.filter((a) => a.severity === 'medium')

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Alertas de actividad</h1>
          <p className="text-sm text-gray-500">
            Últimas 48 horas · Actualizado a las {lastRefresh.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>
        <button onClick={loadAlerts} className="text-sm text-primary-600 hover:underline">
          Actualizar
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : alerts.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
          <p className="text-4xl mb-3">✅</p>
          <p className="text-gray-900 font-semibold">Sin alertas en las últimas 48 horas</p>
          <p className="text-sm text-gray-400 mt-1">Toda la actividad parece normal.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {high.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-danger-600 uppercase tracking-wide mb-3">
                Riesgo alto — {high.length} alerta{high.length !== 1 ? 's' : ''}
              </h2>
              <div className="flex flex-col gap-3">
                {high.map((a) => <AlertCard key={a.log.id} alert={a} />)}
              </div>
            </section>
          )}

          {medium.length > 0 && (
            <section className="mt-2">
              <h2 className="text-sm font-semibold text-warning-600 uppercase tracking-wide mb-3">
                Riesgo medio — {medium.length} alerta{medium.length !== 1 ? 's' : ''}
              </h2>
              <div className="flex flex-col gap-3">
                {medium.map((a) => <AlertCard key={a.log.id} alert={a} />)}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

function AlertCard({ alert }: { alert: Alert }) {
  const { log, reasons, severity } = alert
  const employeeName = (log as Log & { perfiles?: { nombre_completo: string } }).perfiles?.nombre_completo ?? 'Empleado desconocido'

  return (
    <div className={`bg-white rounded-xl border p-5 ${severity === 'high' ? 'border-danger-200' : 'border-warning-200'}`}>
      <div className="flex items-start justify-between mb-3">
        <div>
          <p className="font-semibold text-gray-900">{employeeName}</p>
          <p className="text-xs text-gray-400 mt-0.5">
            {log.tipo === 'entrada' ? 'Entrada' : 'Salida'} · {formatDateTime(log.timestamp_servidor)}
          </p>
        </div>
        <Badge variant={severity === 'high' ? 'danger' : 'warning'}>
          Score {log.puntuacion_fraude}
        </Badge>
      </div>

      <div className="flex flex-wrap gap-2">
        {reasons.map((r) => (
          <span key={r} className={`text-xs px-2.5 py-1 rounded-full font-medium ${
            severity === 'high'
              ? 'bg-danger-50 text-danger-700'
              : 'bg-warning-50 text-warning-700'
          }`}>
            ⚠ {r}
          </span>
        ))}
      </div>

      {log.latitud && log.longitud && (
        <p className="text-xs text-gray-400 mt-2">
          GPS: {log.latitud.toFixed(5)}, {log.longitud.toFixed(5)}
          {log.precision_metros && ` · Precisión: ${Math.round(log.precision_metros)} m`}
        </p>
      )}
    </div>
  )
}
