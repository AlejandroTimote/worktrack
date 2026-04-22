import { useEffect, useState } from 'react'
import { useAttendanceStore } from '../../stores/attendanceStore'
import { Table, type Column } from '../../components/ui/Table'
import { FraudBadge, Badge } from '../../components/ui/Badge'
import { Input } from '../../components/ui/Input'
import { formatDateTime } from '../../utils/formatters'
import type { Database } from '../../types/supabase'

type Log = Database['public']['Tables']['registros_asistencia']['Row'] & {
  perfiles?: { nombre_completo: string } | null
}

export function SupervisorAttendancePage() {
  const { logs, loading, fetchLogs } = useAttendanceStore()
  const [dateFrom, setDateFrom] = useState(new Date(Date.now() - 7 * 86400_000).toISOString().split('T')[0])
  const [dateTo, setDateTo] = useState(new Date().toISOString().split('T')[0])

  useEffect(() => {
    fetchLogs({ dateFrom, dateTo })
  }, [dateFrom, dateTo])

  const columns: Column<Log>[] = [
    {
      key: 'employee',
      header: 'Empleado',
      render: (r) => <span className="font-medium">{r.perfiles?.nombre_completo ?? '—'}</span>,
    },
    {
      key: 'type',
      header: 'Tipo',
      render: (r) => (
        <Badge variant={r.tipo === 'entrada' ? 'success' : 'neutral'}>
          {r.tipo === 'entrada' ? 'Entrada' : 'Salida'}
        </Badge>
      ),
    },
    {
      key: 'timestamp',
      header: 'Fecha y hora',
      render: (r) => <span className="text-gray-600">{formatDateTime(r.timestamp_servidor)}</span>,
    },
    {
      key: 'geofence',
      header: 'Ubicación',
      render: (r) =>
        r.dentro_zona === null
          ? <span className="text-gray-400">Sin GPS</span>
          : r.dentro_zona
          ? <Badge variant="success">En oficina</Badge>
          : <Badge variant="warning">Fuera</Badge>,
    },
    { key: 'fraud', header: 'Riesgo', render: (r) => <FraudBadge score={r.puntuacion_fraude} /> },
  ]

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Asistencia del equipo</h1>
        <p className="text-sm text-gray-500">{logs.length} registros</p>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6 flex gap-4 items-end">
        <Input label="Desde" type="date" value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)} className="w-36" />
        <Input label="Hasta" type="date" value={dateTo}
          onChange={(e) => setDateTo(e.target.value)} className="w-36" />
      </div>

      <Table columns={columns} data={logs as Log[]} keyExtractor={(r) => r.id}
        loading={loading} emptyMessage="Sin registros en este período." />
    </div>
  )
}
