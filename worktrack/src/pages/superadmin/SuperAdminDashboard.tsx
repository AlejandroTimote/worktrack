/**
 * SuperAdminDashboard.tsx
 * -----------------------
 * Panel de control para el super administrador de la plataforma.
 * Muestra todas las empresas registradas con sus métricas de uso.
 *
 * Acceso: solo usuarios con perfiles.es_super_admin = true.
 * No está ligado a ninguna empresa específica (empresa_id agnóstico).
 *
 * Conexiones:
 * - RPC get_platform_stats(): migración 009, devuelve métricas por empresa.
 * - supabase.from('empresas'): actualiza el plan de suscripción.
 * - supabase.from('eventos_suscripcion'): registra el cambio de plan.
 * - SubscriptionPage.tsx: versión para admin de empresa (paso 10).
 * - ProtectedRoute.tsx: verifica es_super_admin antes de renderizar.
 */

import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { formatDateTime } from '../../utils/formatters'

/** Métricas de cada empresa, retornadas por get_platform_stats() */
interface CompanyStat {
  empresa_id: string
  nombre_empresa: string
  plan_suscripcion: string
  total_empleados: number
  total_admins: number
  registros_30d: number
  creado_en: string
}

/** Planes disponibles con sus límites y colores */
const PLANS: Record<string, { label: string; color: string; limit: string }> = {
  free:       { label: 'Free',       color: 'bg-gray-100 text-gray-600',    limit: '5 empleados' },
  starter:    { label: 'Starter',    color: 'bg-blue-100 text-blue-700',    limit: '25 empleados' },
  pro:        { label: 'Pro',        color: 'bg-purple-100 text-purple-700', limit: '100 empleados' },
  enterprise: { label: 'Enterprise', color: 'bg-yellow-100 text-yellow-700', limit: 'Sin límite' },
}

export function SuperAdminDashboard() {
  const [companies, setCompanies] = useState<CompanyStat[]>([])
  const [loading, setLoading] = useState(true)
  const [updatingPlan, setUpdatingPlan] = useState<string | null>(null)

  useEffect(() => { loadStats() }, [])

  /**
   * Carga las estadísticas de todas las empresas via RPC.
   * get_platform_stats() devuelve una fila por empresa con conteos agregados.
   * SECURITY DEFINER garantiza acceso a todas las empresas sin RLS.
   */
  async function loadStats() {
    setLoading(true)
    const { data, error } = await supabase.rpc('get_platform_stats')
    if (error) console.error('[SuperAdmin] Error cargando stats:', error.message)
    setCompanies((data ?? []) as CompanyStat[])
    setLoading(false)
  }

  /**
   * Actualiza el plan de suscripción de una empresa.
   * Registra el cambio en eventos_suscripcion para auditoría.
   * Solo super admins pueden llamar esta función (verificado en RLS y aquí).
   *
   * @param empresaId  - UUID de la empresa a actualizar
   * @param oldPlan    - Plan actual (para el registro de auditoría)
   * @param newPlan    - Nuevo plan seleccionado
   */
  async function changePlan(empresaId: string, oldPlan: string, newPlan: string) {
    if (oldPlan === newPlan) return
    setUpdatingPlan(empresaId)

    const { data: { user } } = await supabase.auth.getUser()

    // Actualizar el plan en empresas
    const { error: updateErr } = await supabase
      .from('empresas')
      .update({ plan_suscripcion: newPlan })
      .eq('id', empresaId)

    if (updateErr) {
      console.error('[SuperAdmin] Error actualizando plan:', updateErr.message)
      setUpdatingPlan(null)
      return
    }

    // Registrar en historial de auditoría
    await supabase.from('eventos_suscripcion').insert({
      empresa_id: empresaId,
      cambiado_por: user?.id,
      plan_anterior: oldPlan,
      plan_nuevo: newPlan,
      notas: 'Cambio manual desde panel super admin',
    })

    // Actualizar estado local sin recargar todo
    setCompanies((prev) => prev.map((c) =>
      c.empresa_id === empresaId ? { ...c, plan_suscripcion: newPlan } : c
    ))
    setUpdatingPlan(null)
  }

  const totalCompanies = companies.length
  const totalEmployees = companies.reduce((s, c) => s + c.total_empleados, 0)
  const totalLogs30d   = companies.reduce((s, c) => s + c.registros_30d, 0)

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Cabecera con gradiente */}
      <div className="bg-gradient-to-r from-yellow-50 to-amber-50 border border-yellow-200 rounded-2xl p-6 mb-6">
        <div className="flex items-center gap-3 mb-1">
          <span className="text-3xl">🏢</span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-gray-900">Panel de Plataforma</h1>
              <span className="px-2 py-0.5 text-xs font-semibold bg-yellow-400 text-yellow-900 rounded-full">SUPER ADMIN</span>
            </div>
            <p className="text-sm text-gray-500">Gestión de todas las empresas registradas en WorkTrack</p>
          </div>
        </div>
      </div>

      {/* KPIs globales */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        {[
          { label: 'Empresas registradas', value: String(totalCompanies), icon: '🏢', color: 'from-blue-50 to-indigo-50 border-blue-200', text: 'text-blue-700' },
          { label: 'Empleados totales',    value: String(totalEmployees), icon: '👥', color: 'from-green-50 to-emerald-50 border-green-200', text: 'text-green-700' },
          { label: 'Fichajes (30 días)',   value: String(totalLogs30d),   icon: '📊', color: 'from-purple-50 to-violet-50 border-purple-200', text: 'text-purple-700' },
        ].map((stat) => (
          <div key={stat.label} className={`bg-gradient-to-br ${stat.color} border rounded-xl p-5`}>
            <p className="text-3xl mb-2">{stat.icon}</p>
            <p className={`text-3xl font-bold ${stat.text}`}>{stat.value}</p>
            <p className="text-sm text-gray-500 mt-1">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* Tabla de empresas */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gray-50/50">
          <h2 className="text-sm font-semibold text-gray-900">Empresas activas ({totalCompanies})</h2>
          <button onClick={loadStats} className="text-xs text-primary-600 hover:underline flex items-center gap-1">
            ↻ Actualizar
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : companies.length === 0 ? (
          <p className="text-center text-gray-400 py-12">Sin empresas registradas.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  {['Empresa', 'Plan', 'Empleados', 'Admins', 'Fichajes 30d', 'Registrada', 'Cambiar plan'].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {companies.map((c) => {
                  const planInfo = PLANS[c.plan_suscripcion] ?? PLANS['free']
                  return (
                    <tr key={c.empresa_id} className="hover:bg-blue-50/30 transition-colors">
                      <td className="px-4 py-3 font-medium text-gray-900">{c.nombre_empresa}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-1 rounded-full text-xs font-semibold ${planInfo.color}`}>
                          {planInfo.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-700 font-medium">{c.total_empleados}</td>
                      <td className="px-4 py-3 text-gray-700">{c.total_admins}</td>
                      <td className="px-4 py-3">
                        <span className={`font-medium ${c.registros_30d > 0 ? 'text-green-600' : 'text-gray-400'}`}>
                          {c.registros_30d}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-xs">{formatDateTime(c.creado_en)}</td>
                      <td className="px-4 py-3">
                        {updatingPlan === c.empresa_id ? (
                          <span className="text-xs text-gray-400 flex items-center gap-1">
                            <span className="h-3 w-3 border border-gray-400 border-t-transparent rounded-full animate-spin" />
                            Actualizando...
                          </span>
                        ) : (
                          <select
                            value={c.plan_suscripcion}
                            onChange={(e) => changePlan(c.empresa_id, c.plan_suscripcion, e.target.value)}
                            className="border border-gray-300 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                          >
                            {Object.entries(PLANS).map(([key, info]) => (
                              <option key={key} value={key}>{info.label} — {info.limit}</option>
                            ))}
                          </select>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
