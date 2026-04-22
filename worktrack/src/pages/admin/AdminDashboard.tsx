import { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../stores/authStore'
import { useRealtime } from '../../hooks/useRealtime'
import { useToast } from '../../components/ui/Toast'
import { LiveFeed, type FeedEvent } from '../../components/admin/LiveFeed'
import { Badge } from '../../components/ui/Badge'
import { formatTime } from '../../utils/formatters'
import type { Database } from '../../types/supabase'

interface StatusRow {
  empleado_id: string
  nombre_completo: string
  ultima_accion: 'entrada' | 'salida'
  ultima_accion_en: string
  dentro_zona: boolean | null
  puntuacion_fraude: number
}

type RegistroAsistencia = Database['public']['Tables']['registros_asistencia']['Row']

export function AdminDashboard() {
  const { user } = useAuthStore()
  const { showToast } = useToast()
  const [statuses, setStatuses] = useState<StatusRow[]>([])
  const [counts, setCounts] = useState({ total: 0, active: 0, alerts: 0 })
  const [feedEvents, setFeedEvents] = useState<FeedEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [realtimeConnected, setRealtimeConnected] = useState(false)

  // Añadir evento al feed y actualizar la vista de estado
  const handleRealtimeEvent = useCallback(
    (log: RegistroAsistencia & { nombre_empleado?: string }) => {
      const event: FeedEvent = {
        id: log.id,
        log,
        receivedAt: new Date(),
      }

      setFeedEvents((prev) => [event, ...prev].slice(0, 50))

      // Actualizar estado del empleado en la tabla de estado actual
      setStatuses((prev) => {
        const existing = prev.findIndex((s) => s.empleado_id === log.empleado_id)
        const row: StatusRow = {
          empleado_id: log.empleado_id,
          nombre_completo: log.nombre_empleado ?? '—',
          ultima_accion: log.tipo,
          ultima_accion_en: log.timestamp_servidor,
          dentro_zona: log.dentro_zona ?? null,
          puntuacion_fraude: log.puntuacion_fraude,
        }
        if (existing >= 0) {
          const updated = [...prev]
          updated[existing] = row
          return updated
        }
        return [row, ...prev]
      })
    },
    []
  )

  // Suscripción Realtime
  useRealtime({
    onCheckIn: (log) => {
      handleRealtimeEvent(log)
      setRealtimeConnected(true)
      if (log.puntuacion_fraude <= 50) {
        showToast(`${log.nombre_empleado} ha registrado entrada`, 'success', 'Entrada registrada')
      }
    },
    onCheckOut: (log) => {
      handleRealtimeEvent(log)
      if (log.puntuacion_fraude <= 50) {
        showToast(`${log.nombre_empleado} ha registrado salida`, 'info', 'Salida registrada')
      }
    },
    onFraudAlert: (log) => {
      handleRealtimeEvent(log)
      showToast(
        `Fichaje sospechoso de ${log.nombre_empleado} (score: ${log.puntuacion_fraude})`,
        'danger',
        '⚠ Actividad sospechosa'
      )
      // Incrementar contador de alertas
      setCounts((c) => ({ ...c, alerts: c.alerts + 1 }))
    },
  })

  useEffect(() => {
    loadDashboard()
  }, [])

  async function loadDashboard() {
    setLoading(true)

    const [statusRes, countRes, alertRes] = await Promise.all([
      supabase
        .from('estado_actual_empleados')
        .select('*')
        .order('ultima_accion_en', { ascending: false }),
      supabase
        .from('perfiles')
        .select('id, activo')
        .neq('rol', 'admin'),
      supabase
        .from('registros_asistencia')
        .select('id')
        .gt('puntuacion_fraude', 50)
        .gte('timestamp_servidor', new Date(Date.now() - 48 * 3600_000).toISOString()),
    ])

    setStatuses((statusRes.data ?? []) as StatusRow[])

    const all = countRes.data ?? []
    setCounts({
      total: all.length,
      active: all.filter((p) => p.activo).length,
      alerts: alertRes.data?.length ?? 0,
    })
    setLoading(false)
  }

  const presentNow = statuses.filter((s) => s.ultima_accion === 'entrada')

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Resumen general</h1>
          <p className="text-sm text-gray-500">{user?.profile.nombre_completo}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${realtimeConnected ? 'bg-success-500 animate-pulse' : 'bg-gray-300'}`} />
          <span className="text-xs text-gray-400">
            {realtimeConnected ? 'En tiempo real' : 'Conectando...'}
          </span>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <StatCard label="Empleados totales" value={String(counts.total)} sub={`${counts.active} activos`} color="blue" />
        <StatCard label="Presentes ahora" value={String(presentNow.length)} sub={`de ${counts.active} activos`} color="green" />
        <Link to="/admin/alerts" className="block">
          <StatCard
            label="Alertas (48h)"
            value={String(counts.alerts)}
            sub="actividad sospechosa"
            color={counts.alerts > 0 ? 'red' : 'green'}
            clickable
          />
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Estado actual de empleados */}
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Estado actual</h2>
            <button onClick={loadDashboard} className="text-xs text-primary-600 hover:underline">
              Actualizar
            </button>
          </div>

          {loading ? (
            <div className="flex justify-center py-10">
              <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : statuses.length === 0 ? (
            <p className="text-center text-sm text-gray-400 py-10">
              No hay fichajes registrados aún.
            </p>
          ) : (
            <div className="divide-y divide-gray-50 max-h-96 overflow-y-auto">
              {statuses.map((s) => (
                <div key={s.empleado_id} className={`flex items-center justify-between px-5 py-3 ${s.puntuacion_fraude > 50 ? 'bg-danger-50' : ''}`}>
                  <div>
                    <p className="text-sm font-medium text-gray-900">{s.nombre_completo}</p>
                    <p className="text-xs text-gray-400">
                      {s.ultima_accion === 'entrada' ? 'Entró' : 'Salió'} · {formatTime(s.ultima_accion_en)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {s.dentro_zona === false && <Badge variant="warning">Fuera</Badge>}
                    {s.puntuacion_fraude > 50 && <Badge variant="danger">⚠ {s.puntuacion_fraude}</Badge>}
                    <Badge variant={s.ultima_accion === 'entrada' ? 'success' : 'neutral'}>
                      {s.ultima_accion === 'entrada' ? 'Presente' : 'Ausente'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Feed de actividad en tiempo real */}
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Actividad en tiempo real</h2>
            {feedEvents.length > 0 && (
              <span className="text-xs text-gray-400">{feedEvents.length} eventos</span>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            <LiveFeed events={feedEvents} />
          </div>
        </div>
      </div>
    </div>
  )
}

function StatCard({
  label, value, sub, color, clickable,
}: {
  label: string; value: string; sub: string
  color: 'blue' | 'green' | 'red'; clickable?: boolean
}) {
  const colors = { blue: 'text-blue-700', green: 'text-success-600', red: 'text-danger-600' }

  return (
    <div className={`bg-white rounded-xl border border-gray-200 p-5 ${clickable ? 'hover:shadow-md transition-shadow cursor-pointer' : ''}`}>
      <p className="text-xs text-gray-500 mb-1">{label}</p>
      <p className={`text-3xl font-bold ${colors[color]}`}>{value}</p>
      <p className="text-xs text-gray-400 mt-1">{sub}</p>
    </div>
  )
}
