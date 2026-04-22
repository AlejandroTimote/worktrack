import { useState, useEffect } from 'react'
import { PDFDownloadLink } from '@react-pdf/renderer'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../stores/authStore'
import { AttendancePdf, type ReportRow } from '../../components/reports/AttendancePdf'
import { exportCSV } from '../../utils/exportUtils'

interface EmployeeOption {
  id: string
  nombre_completo: string
}

interface RawLog {
  id: string
  empleado_id: string
  tipo: 'entrada' | 'salida'
  timestamp_servidor: string
  dentro_zona: boolean | null
  puntuacion_fraude: number
  nombre_empleado: string
  nombre_departamento: string | null
}

function toDateInput(d: Date) {
  return d.toISOString().slice(0, 10)
}

function buildRows(logs: RawLog[]): ReportRow[] {
  const byEmployee: Record<string, RawLog[]> = {}
  for (const log of logs) {
    ;(byEmployee[log.empleado_id] ??= []).push(log)
  }

  const rows: ReportRow[] = []
  for (const empLogs of Object.values(byEmployee)) {
    const sorted = [...empLogs].sort((a, b) =>
      new Date(a.timestamp_servidor).getTime() - new Date(b.timestamp_servidor).getTime()
    )

    const used = new Set<number>()
    for (let i = 0; i < sorted.length; i++) {
      if (used.has(i) || sorted[i].tipo !== 'entrada') continue

      const ci = sorted[i]
      let checkoutIdx = -1
      for (let j = i + 1; j < sorted.length; j++) {
        if (!used.has(j) && sorted[j].tipo === 'salida') {
          checkoutIdx = j
          break
        }
      }
      if (checkoutIdx >= 0) used.add(checkoutIdx)
      used.add(i)

      const checkout = checkoutIdx >= 0 ? sorted[checkoutIdx] : undefined
      const hoursWorked = checkout
        ? (new Date(checkout.timestamp_servidor).getTime() - new Date(ci.timestamp_servidor).getTime()) / 3_600_000
        : null

      // Fecha local (YYYY-MM-DD) correcta para el timezone del usuario
      const localDate = new Date(ci.timestamp_servidor).toLocaleDateString('en-CA')

      rows.push({
        id: ci.id,
        nombre_empleado: ci.nombre_empleado,
        nombre_departamento: ci.nombre_departamento,
        fecha: localDate,
        timestamp_entrada: ci.timestamp_servidor,
        timestamp_salida: checkout?.timestamp_servidor ?? null,
        horas_trabajadas: hoursWorked,
        dentro_zona: ci.dentro_zona,
        puntuacion_fraude: Math.max(ci.puntuacion_fraude, checkout?.puntuacion_fraude ?? 0),
      })
    }
  }

  return rows.sort((a, b) => {
    const nameCmp = a.nombre_empleado.localeCompare(b.nombre_empleado, 'es')
    return nameCmp !== 0 ? nameCmp : a.fecha.localeCompare(b.fecha)
  })
}

export function ReportsPage() {
  const { user } = useAuthStore()
  const companyName = user?.profile.nombre_completo ?? 'Empresa'

  const today = new Date()
  const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1)
  const [dateFrom, setDateFrom] = useState(toDateInput(firstOfMonth))
  const [dateTo, setDateTo] = useState(toDateInput(today))
  const [employeeId, setEmployeeId] = useState('all')
  const [employees, setEmployees] = useState<EmployeeOption[]>([])
  const [rows, setRows] = useState<ReportRow[]>([])
  const [loading, setLoading] = useState(false)
  const [generated, setGenerated] = useState(false)

  useEffect(() => {
    supabase
      .from('perfiles')
      .select('id, nombre_completo')
      .eq('rol', 'empleado')
      .eq('activo', true)
      .order('nombre_completo')
      .then(({ data }) => setEmployees((data ?? []) as EmployeeOption[]))
  }, [])

  async function generate() {
    setLoading(true)
    setGenerated(false)

    let query = supabase
      .from('vista_reportes_asistencia')
      .select('id, empleado_id, nombre_empleado, nombre_departamento, tipo, timestamp_servidor, dentro_zona, puntuacion_fraude')
      .gte('timestamp_servidor', `${dateFrom}T00:00:00`)
      .lte('timestamp_servidor', `${dateTo}T23:59:59`)
      .order('timestamp_servidor', { ascending: true })

    if (employeeId !== 'all') query = query.eq('empleado_id', employeeId)

    const { data, error } = await query

    if (error) {
      console.error(error)
      setLoading(false)
      return
    }

    setRows(buildRows((data ?? []) as RawLog[]))
    setGenerated(true)
    setLoading(false)
  }

  const docEl = generated ? (
    <AttendancePdf
      companyName={companyName}
      dateFrom={dateFrom}
      dateTo={dateTo}
      rows={rows}
    />
  ) : null

  const totalHours = rows.reduce((s, r) => s + (r.horas_trabajadas ?? 0), 0)
  const flaggedCount = rows.filter((r) => r.puntuacion_fraude > 50).length

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Reportes de asistencia</h1>
        <p className="text-sm text-gray-500">Genera reportes PDF del período que necesites</p>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Desde</label>
            <input
              type="date"
              value={dateFrom}
              max={dateTo}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Hasta</label>
            <input
              type="date"
              value={dateTo}
              min={dateFrom}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Empleado</label>
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            >
              <option value="all">Todos los empleados</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.nombre_completo}</option>
              ))}
            </select>
          </div>
        </div>

        <button
          onClick={generate}
          disabled={loading}
          className="bg-primary-600 text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-primary-700 disabled:opacity-60 transition-colors"
        >
          {loading ? (
            <span className="flex items-center gap-2">
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              Generando...
            </span>
          ) : 'Generar reporte'}
        </button>
      </div>

      {/* Resumen */}
      {generated && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            {[
              { label: 'Registros', value: String(rows.length), color: 'text-gray-900' },
              { label: 'Empleados', value: String(new Set(rows.map(r => r.nombre_empleado)).size), color: 'text-blue-700' },
              { label: 'Horas totales', value: `${totalHours.toFixed(1)} h`, color: 'text-success-600' },
              { label: 'Sospechosos', value: String(flaggedCount), color: flaggedCount > 0 ? 'text-danger-600' : 'text-gray-400' },

            ].map((s) => (
              <div key={s.label} className="bg-white rounded-xl border border-gray-200 p-4">
                <p className="text-xs text-gray-500 mb-1">{s.label}</p>
                <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* Preview tabla */}
          <div className="bg-white rounded-xl border border-gray-200 mb-6 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h2 className="text-sm font-semibold text-gray-900">Vista previa</h2>
              <span className="text-xs text-gray-400">{rows.length} registros</span>
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50">
                  <tr>
                    {['Empleado', 'Departamento', 'Fecha', 'Entrada', 'Salida', 'Horas', 'En zona', 'Score'].map((h) => (
                      <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.map((row) => (
                    <tr key={row.id} className={row.puntuacion_fraude > 50 ? 'bg-danger-50' : ''}>
                      <td className="px-4 py-2 font-medium text-gray-900 whitespace-nowrap">{row.nombre_empleado}</td>
                      <td className="px-4 py-2 text-gray-500">{row.nombre_departamento ?? '—'}</td>
                      <td className="px-4 py-2 text-gray-700">{new Date(row.fecha).toLocaleDateString('es-ES')}</td>
                      <td className="px-4 py-2 text-gray-700">{row.timestamp_entrada ? new Date(row.timestamp_entrada).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td className="px-4 py-2 text-gray-700">{row.timestamp_salida ? new Date(row.timestamp_salida).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td className="px-4 py-2 text-gray-700">{row.horas_trabajadas !== null ? `${row.horas_trabajadas.toFixed(1)} h` : '—'}</td>
                      <td className="px-4 py-2">
                        {row.dentro_zona === null ? <span className="text-gray-400">—</span>
                          : row.dentro_zona
                          ? <span className="text-success-600">Sí</span>
                          : <span className="text-warning-600">No</span>}
                      </td>
                      <td className="px-4 py-2">
                        {row.puntuacion_fraude > 50
                          ? <span className="text-danger-600 font-medium">⚠ {row.puntuacion_fraude}</span>
                          : <span className="text-gray-400">{row.puntuacion_fraude}</span>}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-gray-400">
                        Sin registros para el período seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Botones de descarga */}
          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => {
                const headers = ['Empleado', 'Departamento', 'Fecha', 'Entrada', 'Salida', 'Horas', 'En zona', 'Score fraude']
                const csvRows = rows.map((r) => [
                  r.nombre_empleado,
                  r.nombre_departamento ?? '—',
                  new Date(r.fecha + 'T12:00:00').toLocaleDateString('es-ES'),
                  r.timestamp_entrada ? new Date(r.timestamp_entrada).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '—',
                  r.timestamp_salida  ? new Date(r.timestamp_salida).toLocaleTimeString('es-ES',  { hour: '2-digit', minute: '2-digit' }) : '—',
                  r.horas_trabajadas !== null ? `${r.horas_trabajadas.toFixed(2)}` : '—',
                  r.dentro_zona === null ? '—' : r.dentro_zona ? 'Sí' : 'No',
                  String(r.puntuacion_fraude),
                ])
                exportCSV(headers, csvRows, `worktrack-asistencia-${dateFrom}-${dateTo}.csv`)
              }}
              className="inline-flex items-center gap-2 bg-success-600 text-white px-6 py-3 rounded-xl text-sm font-medium hover:bg-success-700 transition-colors"
            >
              ⬇ Descargar Excel (CSV)
            </button>

            {docEl && (
              <PDFDownloadLink
                document={docEl}
                fileName={`worktrack-asistencia-${dateFrom}-${dateTo}.pdf`}
                className="inline-flex items-center gap-2 bg-primary-600 text-white px-6 py-3 rounded-xl text-sm font-medium hover:bg-primary-700 transition-colors"
              >
                {({ loading: pdfLoading }) => pdfLoading ? 'Preparando PDF...' : '⬇ Descargar PDF'}
              </PDFDownloadLink>
            )}
          </div>
        </>
      )}
    </div>
  )
}
