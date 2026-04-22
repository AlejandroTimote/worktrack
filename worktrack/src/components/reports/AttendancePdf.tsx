import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
} from '@react-pdf/renderer'

const styles = StyleSheet.create({
  page: { padding: 40, fontFamily: 'Helvetica', fontSize: 9, color: '#1f2937' },
  header: { marginBottom: 24 },
  companyName: { fontSize: 18, fontFamily: 'Helvetica-Bold', color: '#1d4ed8', marginBottom: 4 },
  reportTitle: { fontSize: 11, color: '#6b7280', marginBottom: 2 },
  dateRange: { fontSize: 9, color: '#9ca3af' },
  divider: { borderBottom: '1pt solid #e5e7eb', marginBottom: 16 },
  stats: { flexDirection: 'row', gap: 16, marginBottom: 20 },
  statBox: { flex: 1, backgroundColor: '#f9fafb', borderRadius: 6, padding: 10, border: '1pt solid #e5e7eb' },
  statLabel: { fontSize: 8, color: '#6b7280', marginBottom: 3 },
  statValue: { fontSize: 14, fontFamily: 'Helvetica-Bold', color: '#1f2937' },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#1d4ed8',
    borderRadius: 4,
    padding: '6 8',
    marginBottom: 2,
  },
  tableRow: {
    flexDirection: 'row',
    padding: '5 8',
    borderBottom: '0.5pt solid #f3f4f6',
  },
  tableRowAlt: {
    backgroundColor: '#f9fafb',
  },
  tableRowFlagged: {
    backgroundColor: '#fef2f2',
  },
  colEmployee: { width: '22%' },
  colDept: { width: '14%' },
  colDate: { width: '12%' },
  colIn: { width: '10%' },
  colOut: { width: '10%' },
  colHours: { width: '10%' },
  colGeo: { width: '10%' },
  colScore: { width: '12%' },
  thText: { color: 'white', fontFamily: 'Helvetica-Bold', fontSize: 8 },
  tdText: { color: '#374151', fontSize: 8 },
  tdBold: { color: '#111827', fontFamily: 'Helvetica-Bold', fontSize: 8 },
  flaggedText: { color: '#dc2626' },
  footer: { position: 'absolute', bottom: 30, left: 40, right: 40, textAlign: 'center', fontSize: 8, color: '#9ca3af' },
})

function fmtTime(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}
function fmtDate(iso: string | null) {
  if (!iso) return '—'
  // 'YYYY-MM-DD' sin hora → añadir mediodía para evitar desplazamiento UTC en zonas UTC-X
  const dt = iso.length === 10 ? new Date(iso + 'T12:00:00') : new Date(iso)
  return dt.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export interface ReportRow {
  id: string
  nombre_empleado: string
  nombre_departamento: string | null
  fecha: string
  timestamp_entrada: string | null
  timestamp_salida: string | null
  horas_trabajadas: number | null
  dentro_zona: boolean | null
  puntuacion_fraude: number
}

interface Props {
  companyName: string
  dateFrom: string
  dateTo: string
  rows: ReportRow[]
}

export function AttendancePdf({ companyName, dateFrom, dateTo, rows }: Props) {
  const totalDays = new Set(rows.map((r) => r.fecha.slice(0, 10))).size
  const totalHours = rows.reduce((s, r) => s + (r.horas_trabajadas ?? 0), 0)
  const flagged = rows.filter((r) => r.puntuacion_fraude > 50).length

  return (
    <Document title={`Asistencia — ${companyName}`} author="WorkTrack">
      <Page size="A4" orientation="landscape" style={styles.page}>
        {/* Cabecera */}
        <View style={styles.header}>
          <Text style={styles.companyName}>{companyName}</Text>
          <Text style={styles.reportTitle}>Reporte de Asistencia</Text>
          <Text style={styles.dateRange}>Período: {dateFrom} — {dateTo}</Text>
        </View>
        <View style={styles.divider} />

        {/* Estadísticas */}
        <View style={styles.stats}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Total registros</Text>
            <Text style={styles.statValue}>{rows.length}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Días con actividad</Text>
            <Text style={styles.statValue}>{totalDays}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Horas totales</Text>
            <Text style={styles.statValue}>{totalHours.toFixed(1)} h</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Fichajes sospechosos</Text>
            <Text style={[styles.statValue, flagged > 0 ? { color: '#dc2626' } : {}]}>{flagged}</Text>
          </View>
        </View>

        {/* Tabla */}
        <View style={styles.tableHeader}>
          <Text style={[styles.thText, styles.colEmployee]}>Empleado</Text>
          <Text style={[styles.thText, styles.colDept]}>Departamento</Text>
          <Text style={[styles.thText, styles.colDate]}>Fecha</Text>
          <Text style={[styles.thText, styles.colIn]}>Entrada</Text>
          <Text style={[styles.thText, styles.colOut]}>Salida</Text>
          <Text style={[styles.thText, styles.colHours]}>Horas</Text>
          <Text style={[styles.thText, styles.colGeo]}>Zona</Text>
          <Text style={[styles.thText, styles.colScore]}>Fraude</Text>
        </View>

        {rows.map((row, i) => {
          const isFlagged = row.puntuacion_fraude > 50
          return (
            <View
              key={row.id}
              style={[styles.tableRow, i % 2 === 1 ? styles.tableRowAlt : {}, isFlagged ? styles.tableRowFlagged : {}]}
            >
              <Text style={[styles.tdBold, styles.colEmployee]} numberOfLines={1}>{row.nombre_empleado}</Text>
              <Text style={[styles.tdText, styles.colDept]} numberOfLines={1}>{row.nombre_departamento ?? '—'}</Text>
              <Text style={[styles.tdText, styles.colDate]}>{fmtDate(row.fecha)}</Text>
              <Text style={[styles.tdText, styles.colIn]}>{fmtTime(row.timestamp_entrada)}</Text>
              <Text style={[styles.tdText, styles.colOut]}>{fmtTime(row.timestamp_salida)}</Text>
              <Text style={[styles.tdText, styles.colHours]}>
                {row.horas_trabajadas !== null ? `${row.horas_trabajadas.toFixed(1)} h` : '—'}
              </Text>
              <Text style={[styles.tdText, styles.colGeo]}>
                {row.dentro_zona === null ? '—' : row.dentro_zona ? 'Sí' : 'No'}
              </Text>
              <Text style={[isFlagged ? styles.flaggedText : styles.tdText, styles.colScore]}>
                {isFlagged ? `⚠ ${row.puntuacion_fraude}` : row.puntuacion_fraude}
              </Text>
            </View>
          )
        })}

        {rows.length === 0 && (
          <View style={{ padding: 20, alignItems: 'center' }}>
            <Text style={{ color: '#9ca3af' }}>Sin registros para el período seleccionado.</Text>
          </View>
        )}

        {/* Pie de página */}
        <Text style={styles.footer} fixed>
          Generado por WorkTrack · {new Date().toLocaleString('es-ES')} · Confidencial
        </Text>
      </Page>
    </Document>
  )
}
