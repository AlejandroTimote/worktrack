import { useEffect, useState, useCallback } from 'react'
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

export function SupervisorDashboard() {
  const { user } = useAuthStore()
  const { showToast } = useToast()
  const [statuses, setStatuses] = useState<StatusRow[]>([])
  const [feedEvents, setFeedEvents] = useState<FeedEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [realtimeConnected, setRealtimeConnected] = useState(false)

  const handleRealtimeEvent = useCallback(
    (log: RegistroAsistencia & { nombre_empleado?: string }) => {
      // El RLS filtra automáticamente: solo recibimos eventos de nuestro departamento
      const event: FeedEvent = { id: log.id, log, receivedAt: new Date() }
      setFeedEvents((prev) => [event, ...prev].slice(0, 30))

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

  useRealtime({
    onCheckIn: (log) => {
      handleRealtimeEvent(log)
      setRealtimeConnected(true)
    },
    onCheckOut: handleRealtimeEvent,
    onFraudAlert: (log) => {
      handleRealtimeEvent(log)
      showToast(
        `Fichaje sospechoso de ${log.nombre_empleado} (score: ${log.puntuacion_fraude})`,
        'danger',
        '⚠ Actividad sospechosa en tu equipo'
      )
    },
  })

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    // RLS filtra automáticamente al departamento del supervisor
    const { data } = await supabase
      .from('estado_actual_empleados')
      .select('*')
      .order('ultima_accion_en', { ascending: false })

    setStatuses((data ?? []) as StatusRow[])
    setLoading(false)
  }

  const present = statuses.filter((s) => s.ultima_accion === 'entrada')

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Mi equipo</h1>
          <p className="text-sm text-gray-500">
            {present.length} de {statuses.length} presentes · {user?.profile.nombre_completo}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${realtimeConnected ? 'bg-success-500 animate-pulse' : 'bg-gray-300'}`} />
          <span className="text-xs text-gray-400">
            {realtimeConnected ? 'Tiempo real' : 'Conectando...'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Estado del equipo */}
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Estado actual</h2>
            <button onClick={load} className="text-xs text-primary-600 hover:underline">
              Actualizar
            </button>
          </div>

          {loading ? (
            <div className="flex justify-center py-10">
              <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : statuses.length === 0 ? (
            <p className="text-center text-sm text-gray-400 py-10">
              No tienes empleados asignados a tu departamento.
            </p>
          ) : (
            <div className="divide-y divide-gray-50 max-h-80 overflow-y-auto">
              {statuses.map((s) => (
                <div key={s.empleado_id} className={`flex items-center justify-between px-5 py-3 ${s.puntuacion_fraude > 50 ? 'bg-danger-50' : ''}`}>
                  <div>
                    <p className="text-sm font-medium text-gray-900">{s.nombre_completo}</p>
                    <p className="text-xs text-gray-400">
                      {s.ultima_accion === 'entrada' ? 'Entró' : 'Salió'} · {formatTime(s.ultima_accion_en)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {s.dentro_zona === false && <Badge variant="warning">Fuera zona</Badge>}
                    {s.puntuacion_fraude > 50 && <Badge variant="danger">⚠ Sospechoso</Badge>}
                    <Badge variant={s.ultima_accion === 'entrada' ? 'success' : 'neutral'}>
                      {s.ultima_accion === 'entrada' ? 'Presente' : 'Ausente'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Feed tiempo real */}
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Actividad reciente</h2>
          </div>
          <div className="max-h-80 overflow-y-auto">
            <LiveFeed events={feedEvents} maxItems={10} />
          </div>
        </div>
      </div>
    </div>
  )
}
