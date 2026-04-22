import { clsx } from 'clsx'
import { Badge } from '../ui/Badge'
import { formatTime } from '../../utils/formatters'
import type { Database } from '../../types/supabase'

type AttendanceLog = Database['public']['Tables']['registros_asistencia']['Row']

export interface FeedEvent {
  id: string
  log: AttendanceLog & { nombre_empleado?: string }
  receivedAt: Date
}

interface LiveFeedProps {
  events: FeedEvent[]
  maxItems?: number
}

export function LiveFeed({ events, maxItems = 15 }: LiveFeedProps) {
  const visible = events.slice(0, maxItems)

  if (visible.length === 0) {
    return (
      <div className="text-center py-8 text-gray-400 text-sm">
        Esperando actividad en tiempo real...
      </div>
    )
  }

  return (
    <div className="flex flex-col divide-y divide-gray-50">
      {visible.map((ev) => (
        <FeedRow key={ev.id} event={ev} />
      ))}
    </div>
  )
}

function FeedRow({ event }: { event: FeedEvent }) {
  const { log } = event
  const isFlagged = log.puntuacion_fraude > 50
  const isCheckIn = log.tipo === 'entrada'

  return (
    <div className={clsx(
      'flex items-center gap-3 px-4 py-3 transition-colors',
      isFlagged && 'bg-danger-50'
    )}>
      {/* Indicador tipo */}
      <span className={clsx(
        'w-2 h-2 rounded-full shrink-0',
        isCheckIn ? 'bg-success-500' : 'bg-gray-400'
      )} />

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900 truncate">
          {log.nombre_empleado ?? 'Empleado desconocido'}
        </p>
        <p className="text-xs text-gray-400">
          {isCheckIn ? 'Entrada' : 'Salida'} · {formatTime(log.timestamp_servidor)}
          {log.dentro_zona === false && ' · Fuera de zona'}
        </p>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {isFlagged && <Badge variant="danger">Score {log.puntuacion_fraude}</Badge>}
        {log.dentro_zona === false && !isFlagged && (
          <Badge variant="warning">Fuera</Badge>
        )}
        {!isFlagged && log.dentro_zona !== false && (
          <Badge variant={isCheckIn ? 'success' : 'neutral'}>
            {isCheckIn ? 'Presente' : 'Salió'}
          </Badge>
        )}
      </div>
    </div>
  )
}
