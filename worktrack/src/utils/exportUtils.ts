import type { Database } from '../types/supabase'
import type { ReportRow } from '../components/reports/AttendancePdf'

type Log = Database['public']['Tables']['registros_asistencia']['Row'] & {
  perfiles?: { nombre_completo: string; departamento_id?: string | null } | null
}

/**
 * Empareja cada entrada con su siguiente salida, en orden cronológico y por empleado.
 * Maneja correctamente múltiples pares por día y turnos que cruzan medianoche.
 */
export function buildReportRows(logs: Log[]): ReportRow[] {
  const byEmployee = new Map<string, Log[]>()
  for (const log of logs) {
    if (!byEmployee.has(log.empleado_id)) byEmployee.set(log.empleado_id, [])
    byEmployee.get(log.empleado_id)!.push(log)
  }

  const rows: ReportRow[] = []

  for (const empLogs of byEmployee.values()) {
    const sorted = [...empLogs].sort(
      (a, b) => new Date(a.timestamp_servidor).getTime() - new Date(b.timestamp_servidor).getTime()
    )

    const used = new Set<number>()

    for (let i = 0; i < sorted.length; i++) {
      if (used.has(i) || sorted[i].tipo !== 'entrada') continue

      const checkin = sorted[i]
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
      const horasWorked = checkout
        ? (new Date(checkout.timestamp_servidor).getTime() - new Date(checkin.timestamp_servidor).getTime()) / 3_600_000
        : null

      // Fecha local (YYYY-MM-DD) para evitar desplazamiento UTC en zonas UTC-X
      const localDate = new Date(checkin.timestamp_servidor).toLocaleDateString('en-CA')

      rows.push({
        id: checkin.id,
        nombre_empleado: checkin.perfiles?.nombre_completo ?? '—',
        nombre_departamento: null,
        fecha: localDate,
        timestamp_entrada: checkin.timestamp_servidor,
        timestamp_salida: checkout?.timestamp_servidor ?? null,
        horas_trabajadas: horasWorked,
        dentro_zona: checkin.dentro_zona,
        puntuacion_fraude: Math.max(checkin.puntuacion_fraude ?? 0, checkout?.puntuacion_fraude ?? 0),
      })
    }
  }

  return rows.sort((a, b) => {
    const nameCmp = a.nombre_empleado.localeCompare(b.nombre_empleado, 'es')
    return nameCmp !== 0 ? nameCmp : a.fecha.localeCompare(b.fecha)
  })
}

/** Descarga datos como archivo CSV UTF-8 con BOM (compatible con Excel). */
export function exportCSV(headers: string[], rows: string[][], filename: string): void {
  const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`
  const content = [
    headers.map(esc).join(','),
    ...rows.map((row) => row.map(esc).join(',')),
  ].join('\r\n')

  const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
