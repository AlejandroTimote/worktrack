/**
 * SubscriptionPage.tsx
 * ---------------------
 * Panel de suscripción y facturación para administradores de empresa.
 * Muestra el plan actual, el uso versus límites, historial de cambios
 * y un CTA para upgrade (pendiente de integración con Stripe).
 *
 * Acceso: solo rol 'admin' (protegido en ProtectedRoute + ruta).
 *
 * Conexiones:
 * - supabase.from('empresas'): lee plan_suscripcion y configuracion.
 * - supabase.from('perfiles'): cuenta empleados activos.
 * - supabase.from('eventos_suscripcion'): muestra historial de planes.
 * - SuperAdminDashboard.tsx: la vista del superadmin para gestionar esto.
 * - migration 009: define la tabla eventos_suscripcion y la función es_super_admin_fn.
 */

import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../stores/authStore'
import { formatDateTime } from '../../utils/formatters'

/** Definición de planes con límites y precios ilustrativos */
const PLAN_CONFIG = {
  free: {
    label: 'Free',
    price: 'Gratis',
    color: 'border-gray-200',
    badge: 'bg-gray-100 text-gray-700',
    limits: { employees: 5, channels: 3, reports: false, biometric: false, support: 'Comunidad' },
    features: ['Hasta 5 empleados', '3 canales de chat', 'Dashboard básico', 'Soporte por comunidad'],
  },
  starter: {
    label: 'Starter',
    price: '€29 / mes',
    color: 'border-blue-200',
    badge: 'bg-blue-100 text-blue-700',
    limits: { employees: 25, channels: 10, reports: true, biometric: false, support: 'Email' },
    features: ['Hasta 25 empleados', '10 canales de chat', 'Reportes PDF', 'Soporte por email (24h)'],
  },
  pro: {
    label: 'Pro',
    price: '€89 / mes',
    color: 'border-purple-200',
    badge: 'bg-purple-100 text-purple-700',
    limits: { employees: 100, channels: -1, reports: true, biometric: true, support: 'Prioritario' },
    features: ['Hasta 100 empleados', 'Canales ilimitados', 'Biometría + GPS avanzado', 'Soporte prioritario'],
  },
  enterprise: {
    label: 'Enterprise',
    price: 'A medida',
    color: 'border-yellow-300',
    badge: 'bg-yellow-100 text-yellow-700',
    limits: { employees: -1, channels: -1, reports: true, biometric: true, support: 'Dedicado' },
    features: ['Empleados ilimitados', 'SLA 99.9%', 'Integración ERP/HRM', 'Manager dedicado'],
  },
} as const

type PlanKey = keyof typeof PLAN_CONFIG

interface SubEvent {
  id: string
  plan_anterior: string | null
  plan_nuevo: string
  notas: string | null
  creado_en: string
}

export function SubscriptionPage() {
  const { user } = useAuthStore()
  const [currentPlan, setCurrentPlan] = useState<PlanKey>('free')
  const [employeeCount, setEmployeeCount] = useState(0)
  const [history, setHistory] = useState<SubEvent[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => { loadData() }, [])

  /**
   * Carga el plan actual, conteo de empleados e historial de cambios.
   * Ejecuta tres queries en paralelo para minimizar el tiempo de carga.
   */
  async function loadData() {
    setLoading(true)
    const empresaId = user?.profile.empresa_id
    if (!empresaId) { setLoading(false); return }

    const [empresaRes, countRes, historyRes] = await Promise.all([
      supabase.from('empresas').select('plan_suscripcion').eq('id', empresaId).single(),
      supabase.from('perfiles').select('id', { count: 'exact', head: true }).eq('empresa_id', empresaId).eq('rol', 'empleado').eq('activo', true),
      supabase.from('eventos_suscripcion').select('id, plan_anterior, plan_nuevo, notas, creado_en').eq('empresa_id', empresaId).order('creado_en', { ascending: false }).limit(10),
    ])

    setCurrentPlan((empresaRes.data?.plan_suscripcion as PlanKey) ?? 'free')
    setEmployeeCount(countRes.count ?? 0)
    setHistory((historyRes.data ?? []) as SubEvent[])
    setLoading(false)
  }

  const plan = PLAN_CONFIG[currentPlan] ?? PLAN_CONFIG.free
  const employeeLimit = plan.limits.employees
  const usagePct = employeeLimit === -1 ? 0 : Math.min((employeeCount / employeeLimit) * 100, 100)
  const nearLimit = employeeLimit !== -1 && employeeCount >= employeeLimit * 0.8

  if (loading) {
    return (
      <div className="flex justify-center items-center h-full">
        <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Suscripción y facturación</h1>
        <p className="text-sm text-gray-500">Gestiona el plan de tu empresa</p>
      </div>

      {/* Plan actual */}
      <div className={`bg-white rounded-2xl border-2 ${plan.color} p-6 mb-6`}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <p className="text-xs text-gray-500 mb-1">Plan actual</p>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold text-gray-900">{plan.label}</h2>
              <span className={`px-2.5 py-1 text-xs font-semibold rounded-full ${plan.badge}`}>
                {plan.price}
              </span>
            </div>
          </div>
          <span className="text-3xl">✨</span>
        </div>

        {/* Uso de empleados */}
        <div className="mb-4">
          <div className="flex justify-between text-xs text-gray-500 mb-1">
            <span>Empleados activos</span>
            <span className={nearLimit ? 'text-warning-600 font-semibold' : ''}>
              {employeeCount} / {employeeLimit === -1 ? '∞' : employeeLimit}
            </span>
          </div>
          {employeeLimit !== -1 && (
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${usagePct >= 90 ? 'bg-danger-500' : usagePct >= 70 ? 'bg-warning-500' : 'bg-success-500'}`}
                style={{ width: `${usagePct}%` }}
              />
            </div>
          )}
          {nearLimit && (
            <p className="text-xs text-warning-600 mt-1">
              ⚠ Te acercas al límite de tu plan. Considera hacer upgrade.
            </p>
          )}
        </div>

        {/* Funcionalidades del plan */}
        <ul className="grid grid-cols-2 gap-2">
          {plan.features.map((f) => (
            <li key={f} className="flex items-center gap-1.5 text-sm text-gray-700">
              <span className="text-success-500 text-xs">✓</span>
              {f}
            </li>
          ))}
        </ul>
      </div>

      {/* Comparativa de planes (upgrade) */}
      <h2 className="text-sm font-semibold text-gray-900 mb-4">Planes disponibles</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {(Object.entries(PLAN_CONFIG) as [PlanKey, typeof PLAN_CONFIG[PlanKey]][]).map(([key, p]) => {
          const isCurrent = key === currentPlan
          const isDowngrade = Object.keys(PLAN_CONFIG).indexOf(key) < Object.keys(PLAN_CONFIG).indexOf(currentPlan)
          return (
            <div
              key={key}
              className={`bg-white rounded-xl border-2 p-4 flex flex-col gap-3 transition-shadow ${isCurrent ? 'border-primary-400 shadow-md' : 'border-gray-200 hover:shadow-sm'}`}
            >
              <div>
                <p className="font-semibold text-gray-900">{p.label}</p>
                <p className="text-xs text-gray-400">{p.price}</p>
              </div>
              <ul className="flex-1 space-y-1">
                {p.features.map((f) => (
                  <li key={f} className="text-xs text-gray-600 flex items-start gap-1">
                    <span className="text-success-500 mt-0.5">✓</span>{f}
                  </li>
                ))}
              </ul>
              {isCurrent ? (
                <div className="text-center py-1.5 rounded-lg bg-primary-50 text-primary-700 text-xs font-semibold">
                  Plan actual
                </div>
              ) : (
                <button
                  onClick={() => alert('Integración con Stripe pendiente. Contacta: soporte@worktrack.app')}
                  className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${isDowngrade ? 'border border-gray-300 text-gray-600 hover:bg-gray-50' : 'bg-primary-600 text-white hover:bg-primary-700'}`}
                >
                  {isDowngrade ? 'Bajar a este plan' : '⬆ Mejorar a ' + p.label}
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* Historial de cambios */}
      {history.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Historial de cambios de plan</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {history.map((ev) => (
              <div key={ev.id} className="px-5 py-3 flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-900">
                    {ev.plan_anterior ? `${ev.plan_anterior} → ` : ''}<strong>{ev.plan_nuevo}</strong>
                  </p>
                  {ev.notas && <p className="text-xs text-gray-400">{ev.notas}</p>}
                </div>
                <p className="text-xs text-gray-400">{formatDateTime(ev.creado_en)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
