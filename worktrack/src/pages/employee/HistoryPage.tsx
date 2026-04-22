import { useEffect, useState } from 'react'
import { PDFDownloadLink } from '@react-pdf/renderer'
import { useAttendanceStore } from '../../stores/attendanceStore'
import { useAuthStore } from '../../stores/authStore'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { AttendancePdf } from '../../components/reports/AttendancePdf'
import { buildReportRows, exportCSV } from '../../utils/exportUtils'
import { formatHours } from '../../utils/formatters'
import { supabase } from '../../lib/supabase'

function toInput(d: Date) {
  return d.toLocaleDateString('en-CA') // YYYY-MM-DD en timezone local
}

export function EmployeeHistoryPage() {
  const { logs, loading, fetchLogs } = useAttendanceStore()
  const { user } = useAuthStore()

  const today = new Date()
  const [dateFrom, setDateFrom] = useState(toInput(new Date(Date.now() - 30 * 86_400_000)))
  const [dateTo, setDateTo]     = useState(toInput(today))
  const [companyName, setCompanyName] = useState('WorkTrack')

  useEffect(() => {
    if (user?.profile.empresa_id) {
      supabase.from('empresas').select('nombre').eq('id', user.profile.empresa_id).single()
        .then(({ data }) => { if (data?.nombre) setCompanyName(data.nombre) })
    }
  }, [user?.profile.empresa_id])

  useEffect(() => {
    // Añadir un día al dateTo para cubrir entradas nocturnas cuyo UTC es el día siguiente
    const toPlus = toInput(new Date(new Date(dateTo).getTime() + 86_400_000))
    fetchLogs({ dateFrom, dateTo: toPlus })
  }, [dateFrom, dateTo])

  // Pares entrada→salida usando el algoritmo secuencial correcto
  const rows = buildReportRows(logs)

  // ── CSV ──────────────────────────────────────────────────────────────────
  function handleExportCSV() {
    const headers = ['Fecha', 'Entrada', 'Salida', 'Horas trabajadas', 'En zona', 'Estado']
    const csvRows = rows.map((r) => {
      const entrada = r.timestamp_entrada
        ? new Date(r.timestamp_entrada).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        : '—'
      const salida = r.timestamp_salida
        ? new Date(r.timestamp_salida).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
        : '—'
      const horas = r.horas_trabajadas !== null ? formatHours(r.horas_trabajadas) : '—'
      const zona = r.dentro_zona === null ? 'Sin GPS' : r.dentro_zona ? 'En oficina' : 'Fuera'
      const estado = !r.timestamp_entrada ? 'Sin entrada' : !r.timestamp_salida ? 'Sin salida' : 'Completo'
      const fecha = new Date(r.fecha + 'T12:00:00').toLocaleDateString('es-ES')
      return [fecha, entrada, salida, horas, zona, estado]
    })
    exportCSV(headers, csvRows, `mi-asistencia-${dateFrom}-${dateTo}.csv`)
  }

  // ── PDF data ─────────────────────────────────────────────────────────────
  const pdfDoc = (
    <AttendancePdf
      companyName={companyName}
      dateFrom={dateFrom}
      dateTo={dateTo}
      rows={rows}
    />
  )

  const totalHoras = rows.reduce((s, r) => s + (r.horas_trabajadas ?? 0), 0)

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Cabecera */}
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Mi historial</h1>
          <p className="text-sm text-gray-500">{rows.length} registros · {formatHours(totalHoras)} trabajadas</p>
        </div>

        {/* Botones de exportación */}
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={handleExportCSV} disabled={rows.length === 0}>
            ⬇ Exportar Excel
          </Button>
          {rows.length > 0 ? (
            <PDFDownloadLink
              document={pdfDoc}
              fileName={`mi-asistencia-${dateFrom}-${dateTo}.pdf`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-danger-600 text-white hover:bg-danger-700 transition-colors disabled:opacity-60"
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

      {/* Filtros de fecha */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6 flex flex-wrap gap-4 items-end">
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Desde</label>
          <input
            type="date"
            value={dateFrom}
            max={dateTo}
            onChange={(e) => setDateFrom(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Hasta</label>
          <input
            type="date"
            value={dateTo}
            min={dateFrom}
            max={toInput(today)}
            onChange={(e) => setDateTo(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>
        <p className="text-xs text-gray-400 pb-2">
          Mostrando del {new Date(dateFrom + 'T12:00:00').toLocaleDateString('es-ES')} al {new Date(dateTo + 'T12:00:00').toLocaleDateString('es-ES')}
        </p>
      </div>

      {/* Tabla */}
      {loading ? (
        <div className="flex justify-center py-12">
          <span className="w-6 h-6 border-2 border-gray-200 border-t-primary-500 rounded-full animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <p className="text-gray-400">No hay registros en el período seleccionado.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                {['Fecha', 'Entrada', 'Salida', 'Horas', 'Ubicación', 'Estado'].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((row) => {
                const entrada = row.timestamp_entrada
                  ? new Date(row.timestamp_entrada).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
                  : null
                const salida = row.timestamp_salida
                  ? new Date(row.timestamp_salida).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
                  : null
                const isFlagged = row.puntuacion_fraude > 50

                return (
                  <tr key={row.id} className={isFlagged ? 'bg-warning-50' : 'hover:bg-gray-50'}>
                    <td className="px-4 py-3 font-medium text-gray-900">
                      {new Date(row.fecha + 'T12:00:00').toLocaleDateString('es-ES', {
                        weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
                      })}
                    </td>
                    <td className="px-4 py-3">
                      {entrada
                        ? <span className="text-success-600 font-medium">{entrada}</span>
                        : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      {salida
                        ? <span className="text-gray-700">{salida}</span>
                        : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {row.horas_trabajadas !== null ? formatHours(row.horas_trabajadas) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      {row.dentro_zona === null
                        ? <span className="text-gray-300 text-xs">Sin GPS</span>
                        : row.dentro_zona
                        ? <Badge variant="success">En oficina</Badge>
                        : <Badge variant="warning">Fuera</Badge>}
                    </td>
                    <td className="px-4 py-3">
                      {!row.timestamp_entrada
                        ? <Badge variant="danger">Sin entrada</Badge>
                        : !row.timestamp_salida
                        ? <Badge variant="warning">Sin salida</Badge>
                        : <Badge variant="success">Completo</Badge>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
