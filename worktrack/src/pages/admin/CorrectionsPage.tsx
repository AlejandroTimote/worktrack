import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Table, type Column } from '../../components/ui/Table'
import { formatDateTime } from '../../utils/formatters'

interface Correction {
  id: string
  creado_en: string
  motivo: string
  valores_anteriores: Record<string, unknown>
  admin: { nombre_completo: string } | null
  log: { tipo: string; timestamp_servidor: string; empleado: { nombre_completo: string } | null } | null
}

export function CorrectionsPage() {
  const [corrections, setCorrections] = useState<Correction[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    load()
  }, [])

  async function load() {
    setLoading(true)

    // Join: correction → admin profile, → registro_asistencia → employee profile
    const { data } = await supabase
      .from('correcciones_asistencia')
      .select(`
        id,
        creado_en,
        motivo,
        valores_anteriores,
        admin:admin_id (nombre_completo),
        log:registro_asistencia_id (
          tipo,
          timestamp_servidor,
          empleado:empleado_id (nombre_completo)
        )
      `)
      .order('creado_en', { ascending: false })
      .limit(200)

    setCorrections((data ?? []) as unknown as Correction[])
    setLoading(false)
  }

  const columns: Column<Correction>[] = [
    {
      key: 'date',
      header: 'Fecha corrección',
      render: (r) => <span className="text-gray-600">{formatDateTime(r.creado_en)}</span>,
    },
    {
      key: 'employee',
      header: 'Empleado',
      render: (r) => (
        <span className="font-medium">
          {(r.log as unknown as { empleado?: { nombre_completo: string } })?.empleado?.nombre_completo ?? '—'}
        </span>
      ),
    },
    {
      key: 'log_type',
      header: 'Registro',
      render: (r) => {
        const log = r.log as unknown as { tipo: string; timestamp_servidor: string } | null
        if (!log) return <span className="text-gray-400">—</span>
        return (
          <div>
            <span className="font-medium capitalize">{log.tipo === 'entrada' ? 'Entrada' : 'Salida'}</span>
            <p className="text-xs text-gray-400">{formatDateTime(log.timestamp_servidor)}</p>
          </div>
        )
      },
    },
    {
      key: 'admin',
      header: 'Realizada por',
      render: (r) => (
        <span className="text-gray-600">
          {(r.admin as unknown as { nombre_completo: string } | null)?.nombre_completo ?? '—'}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Motivo',
      render: (r) => <span className="text-gray-700 text-xs">{r.motivo}</span>,
    },
  ]

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Auditoría de correcciones</h1>
        <p className="text-sm text-gray-500">
          Registro inmutable de todas las correcciones manuales realizadas sobre fichajes. Cada corrección registra quién la hizo y por qué.
        </p>
      </div>

      {corrections.length === 0 && !loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
          <p className="text-2xl mb-2">📋</p>
          <p className="text-gray-600 font-medium">Sin correcciones registradas</p>
          <p className="text-sm text-gray-400 mt-1">
            Las correcciones a fichajes aparecerán aquí con su trazabilidad completa.
          </p>
        </div>
      ) : (
        <Table
          columns={columns}
          data={corrections}
          keyExtractor={(r) => r.id}
          loading={loading}
          emptyMessage="Sin correcciones registradas."
        />
      )}
    </div>
  )
}
