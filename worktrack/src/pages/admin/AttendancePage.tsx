import { useEffect, useState } from 'react'
import { PDFDownloadLink } from '@react-pdf/renderer'
import { useAttendanceStore } from '../../stores/attendanceStore'
import { useEmployeeStore } from '../../stores/employeeStore'
import { Table, type Column } from '../../components/ui/Table'
import { FraudBadge, Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Modal } from '../../components/ui/Modal'
import { AttendancePdf } from '../../components/reports/AttendancePdf'
import { buildReportRows, exportCSV } from '../../utils/exportUtils'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../stores/authStore'
import { formatDateTime } from '../../utils/formatters'
import type { Database } from '../../types/supabase'

type Log = Database['public']['Tables']['registros_asistencia']['Row'] & {
  perfiles?: { nombre_completo: string } | null
}

export function AttendancePage() {
  const { user } = useAuthStore()
  const { logs, loading, fetchLogs } = useAttendanceStore()
  const { employees, fetchEmployees } = useEmployeeStore()

  const [filters, setFilters] = useState({
    dateFrom: new Date(Date.now() - 7 * 86400_000).toISOString().split('T')[0],
    dateTo: new Date().toISOString().split('T')[0],
    employeeId: '',
    onlyFlagged: false,
  })

  const [selectedLog, setSelectedLog] = useState<Log | null>(null)
  const [correctionReason, setCorrectionReason] = useState('')
  const [correcting, setCorrecting] = useState(false)
  const [correctionError, setCorrectionError] = useState<string | null>(null)
  const [companyName, setCompanyName] = useState('WorkTrack')

  useEffect(() => {
    if (user?.profile.empresa_id) {
      supabase.from('empresas').select('nombre').eq('id', user.profile.empresa_id).single()
        .then(({ data }) => { if (data?.nombre) setCompanyName(data.nombre) })
    }
  }, [user?.profile.empresa_id])

  useEffect(() => {
    fetchEmployees()
  }, [])

  useEffect(() => {
    fetchLogs({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      employeeId: filters.employeeId || undefined,
      onlyFlagged: filters.onlyFlagged,
    })
  }, [filters])

  // ── Exportación ──────────────────────────────────────────────────────────
  function handleExportCSV() {
    const headers = ['Empleado', 'Tipo', 'Fecha', 'Hora', 'En zona', 'Score fraude']
    const csvRows = (logs as Log[]).map((r) => {
      const dt = new Date(r.timestamp_servidor)
      return [
        (r as Log).perfiles?.nombre_completo ?? '—',
        r.tipo === 'entrada' ? 'Entrada' : 'Salida',
        dt.toLocaleDateString('es-ES'),
        dt.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
        r.dentro_zona === null ? 'Sin GPS' : r.dentro_zona ? 'Sí' : 'No',
        String(r.puntuacion_fraude ?? 0),
      ]
    })
    exportCSV(headers, csvRows, `asistencia-${filters.dateFrom}-${filters.dateTo}.csv`)
  }

  const reportRows = buildReportRows(logs as Log[])
  const pdfDoc = (
    <AttendancePdf
      companyName={companyName}
      dateFrom={filters.dateFrom}
      dateTo={filters.dateTo}
      rows={reportRows}
    />
  )

  const submitCorrection = async () => {
    if (!selectedLog || !correctionReason.trim()) return
    setCorrecting(true)
    setCorrectionError(null)

    const { error } = await supabase.from('correcciones_asistencia').insert({
      registro_asistencia_id: selectedLog.id,
      admin_id: user!.id,
      empresa_id: user!.profile.empresa_id,
      motivo: correctionReason,
      valores_anteriores: { tipo: selectedLog.tipo, timestamp_servidor: selectedLog.timestamp_servidor },
      valores_nuevos: {},
    })

    if (error) {
      setCorrectionError(error.message)
    } else {
      setSelectedLog(null)
      setCorrectionReason('')
    }
    setCorrecting(false)
  }

  const columns: Column<Log>[] = [
    {
      key: 'employee',
      header: 'Empleado',
      render: (r) => (
        <span className="font-medium">
          {(r as Log & { perfiles?: { nombre_completo: string } }).perfiles?.nombre_completo ?? '—'}
        </span>
      ),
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
    {
      key: 'fraud',
      header: 'Riesgo',
      render: (r) => <FraudBadge score={r.puntuacion_fraude} />,
    },
    {
      key: 'actions',
      header: '',
      render: (r) => (
        <button
          className="text-xs text-primary-600 hover:underline"
          onClick={(e) => { e.stopPropagation(); setSelectedLog(r as Log) }}
        >
          Detalle
        </button>
      ),
    },
  ]

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Historial de asistencia</h1>
          <p className="text-sm text-gray-500">{logs.length} registros encontrados</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={handleExportCSV} disabled={logs.length === 0}>
            ⬇ Exportar Excel
          </Button>
          {logs.length > 0 ? (
            <PDFDownloadLink
              document={pdfDoc}
              fileName={`asistencia-${filters.dateFrom}-${filters.dateTo}.pdf`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-danger-600 text-white hover:bg-danger-700 transition-colors"
            >
              {({ loading: pdfLoading }) => pdfLoading ? 'Preparando…' : '⬇ Exportar PDF'}
            </PDFDownloadLink>
          ) : (
            <span className="inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium bg-gray-100 text-gray-400 cursor-not-allowed">
              ⬇ Exportar PDF
            </span>
          )}
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6 flex flex-wrap gap-4 items-end">
        <Input
          label="Desde"
          type="date"
          value={filters.dateFrom}
          onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
          className="w-36"
        />
        <Input
          label="Hasta"
          type="date"
          value={filters.dateTo}
          onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
          className="w-36"
        />
        <Select
          label="Empleado"
          placeholder="Todos"
          options={employees.filter((e) => e.rol !== 'admin').map((e) => ({ value: e.id, label: e.nombre_completo }))}
          value={filters.employeeId}
          onChange={(e) => setFilters((f) => ({ ...f, employeeId: e.target.value }))}
          className="w-48"
        />
        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer pb-1">
          <input
            type="checkbox"
            checked={filters.onlyFlagged}
            onChange={(e) => setFilters((f) => ({ ...f, onlyFlagged: e.target.checked }))}
            className="rounded border-gray-300 text-danger-600"
          />
          Solo sospechosos
        </label>
      </div>

      <Table columns={columns} data={logs as Log[]} keyExtractor={(r) => r.id} loading={loading}
        emptyMessage="No hay registros para los filtros seleccionados." />

      {/* Modal detalle y corrección */}
      <Modal
        open={!!selectedLog}
        onClose={() => { setSelectedLog(null); setCorrectionReason(''); setCorrectionError(null) }}
        title="Detalle del fichaje"
        size="lg"
      >
        {selectedLog && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <Detail label="Tipo" value={selectedLog.tipo === 'entrada' ? 'Entrada' : 'Salida'} />
              <Detail label="Timestamp servidor" value={formatDateTime(selectedLog.timestamp_servidor)} />
              <Detail label="Puntuación fraude" value={String(selectedLog.puntuacion_fraude)} />
              <Detail label="Ubicación" value={selectedLog.dentro_zona === null ? 'Sin GPS' : selectedLog.dentro_zona ? 'En oficina' : 'Fuera de zona GPS'} />
              <Detail label="Lat/Lng" value={selectedLog.latitud ? `${selectedLog.latitud.toFixed(5)}, ${selectedLog.longitud?.toFixed(5)}` : '—'} />
              <Detail label="Dispositivo" value={selectedLog.id_dispositivo?.slice(0, 20) ?? '—'} />
              <Detail label="IP" value={selectedLog.direccion_ip ?? '—'} />
              <Detail label="Biometría" value={selectedLog.biometria_verificada ? 'Sí' : 'No'} />
            </div>

            {selectedLog.notas && (
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Notas</p>
                <p className="text-sm text-gray-700">{selectedLog.notas}</p>
              </div>
            )}

            <div className="border-t border-gray-100 pt-4">
              <p className="text-sm font-semibold text-gray-900 mb-2">Registrar corrección</p>
              <p className="text-xs text-gray-500 mb-3">
                El registro original no se modifica. La corrección queda en el historial de auditoría.
              </p>
              <textarea
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Motivo de la corrección..."
                rows={3}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
              {correctionError && (
                <p className="text-xs text-danger-600 mt-1">{correctionError}</p>
              )}
              <div className="flex justify-end mt-3">
                <Button
                  size="sm"
                  onClick={submitCorrection}
                  loading={correcting}
                  disabled={!correctionReason.trim()}
                >
                  Guardar corrección
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-gray-400">{label}</p>
      <p className="text-sm text-gray-900 font-medium">{value}</p>
    </div>
  )
}
