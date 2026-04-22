/**
 * RolesPage.tsx
 * Gestión de pantallas por rol mediante catálogo central.
 * Cada pantalla se define UNA vez con su ruta por rol.
 * Checkboxes simples para activar/desactivar por rol.
 */

import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useToast } from '../../components/ui/Toast'

type RolKey = 'superadmin' | 'admin' | 'supervisor' | 'empleado'

interface CatalogScreen {
  id:     string
  label:  string
  icon:   string
  routes: Partial<Record<RolKey, string>>
}

// Catálogo central: cada pantalla definida UNA sola vez.
// routes indica en qué rol existe y con qué ruta.
const CATALOG: CatalogScreen[] = [
  { id: 'sa_platform',  label: 'Plataforma',   icon: '▦',  routes: { superadmin: '/superadmin' } },
  { id: 'sa_companies', label: 'Empresas',      icon: '🏢', routes: { superadmin: '/superadmin/companies' } },
  { id: 'sa_planes',    label: 'Planes',        icon: '💳', routes: { superadmin: '/superadmin/planes' } },
  { id: 'sa_users',     label: 'Usuarios',      icon: '👥', routes: { superadmin: '/superadmin/users' } },
  { id: 'sa_roles',     label: 'Roles',         icon: '🔑', routes: { superadmin: '/superadmin/roles' } },
  { id: 'sa_audit',     label: 'Auditoría',     icon: '📋', routes: { superadmin: '/superadmin/auditoria' } },
  { id: 'dashboard',    label: 'Dashboard',     icon: '▦',  routes: { admin: '/admin' } },
  { id: 'my_team',      label: 'Mi equipo',     icon: '👥', routes: { supervisor: '/supervisor' } },
  { id: 'clock',        label: 'Fichar',        icon: '⏱',  routes: { empleado: '/employee' } },
  { id: 'employees',    label: 'Empleados',     icon: '👥', routes: { superadmin: '/admin/employees',   admin: '/admin/employees' } },
  { id: 'departments',  label: 'Departamentos', icon: '🏗️', routes: { superadmin: '/admin/departments', admin: '/admin/departments' } },
  { id: 'shifts',       label: 'Horarios',      icon: '🕐', routes: { superadmin: '/admin/shifts',       admin: '/admin/shifts' } },
  { id: 'geofences',    label: 'Zonas GPS',     icon: '📍', routes: { superadmin: '/admin/geofences',    admin: '/admin/geofences' } },
  { id: 'attendance',   label: 'Asistencia',    icon: '📋', routes: { superadmin: '/admin/attendance',   admin: '/admin/attendance',  supervisor: '/supervisor/attendance' } },
  { id: 'history',      label: 'Mi historial',  icon: '📋', routes: { empleado: '/employee/history' } },
  { id: 'alerts',       label: 'Alertas',       icon: '🔔', routes: { superadmin: '/admin/alerts',       admin: '/admin/alerts',      supervisor: '/supervisor/alerts' } },
  { id: 'chat',         label: 'Mensajes',      icon: '💬', routes: { superadmin: '/admin/chat',         admin: '/admin/chat',        supervisor: '/supervisor/chat',  empleado: '/employee/chat' } },
  { id: 'reports',      label: 'Reportes',      icon: '📊', routes: { superadmin: '/admin/reports',      admin: '/admin/reports' } },
  { id: 'corrections',  label: 'Correcciones',  icon: '🔏', routes: { superadmin: '/admin/corrections',  admin: '/admin/corrections' } },
  { id: 'subscription', label: 'Suscripción',   icon: '💳', routes: { admin: '/admin/subscription' } },
]

interface RolConfig {
  rol:            string
  etiqueta:       string
  descripcion:    string
  color:          string
  pantallas_json: { nombre: string; ruta: string; icono: string }[]
}

const ROL_META: Record<RolKey, { icon: string; colorHeader: string; colorCheck: string; colorBtn: string }> = {
  superadmin: { icon: '⭐', colorHeader: 'bg-yellow-50 border-yellow-200', colorCheck: 'accent-yellow-600', colorBtn: 'bg-yellow-600 hover:bg-yellow-700' },
  admin:      { icon: '👑', colorHeader: 'bg-blue-50 border-blue-200',    colorCheck: 'accent-blue-600',   colorBtn: 'bg-blue-600 hover:bg-blue-700'    },
  supervisor: { icon: '🎯', colorHeader: 'bg-green-50 border-green-200',  colorCheck: 'accent-green-600',  colorBtn: 'bg-green-600 hover:bg-green-700'  },
  empleado:   { icon: '👤', colorHeader: 'bg-gray-50 border-gray-200',    colorCheck: 'accent-gray-600',   colorBtn: 'bg-gray-600 hover:bg-gray-700'    },
}

export function RolesPage() {
  const { showToast } = useToast()
  const [configs, setConfigs]   = useState<Record<RolKey, RolConfig | null>>({ superadmin: null, admin: null, supervisor: null, empleado: null })
  const [enabled, setEnabled]   = useState<Record<RolKey, Set<string>>>({ superadmin: new Set(), admin: new Set(), supervisor: new Set(), empleado: new Set() })
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState<RolKey | null>(null)

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const { data } = await supabase
      .from('configuracion_roles')
      .select('*')
      .in('rol', ['superadmin', 'admin', 'supervisor', 'empleado'])

    if (!data) { setLoading(false); return }

    const newConfigs = { superadmin: null, admin: null, supervisor: null, empleado: null } as typeof configs
    const newEnabled: Record<RolKey, Set<string>> = { superadmin: new Set(), admin: new Set(), supervisor: new Set(), empleado: new Set() }

    for (const row of data as RolConfig[]) {
      const rol = row.rol as RolKey
      newConfigs[rol] = row
      // Determinar qué pantallas del catálogo están activas comparando rutas
      for (const screen of CATALOG) {
        const route = screen.routes[rol]
        if (route && row.pantallas_json.some((p) => p.ruta === route)) {
          newEnabled[rol].add(screen.id)
        }
      }
    }

    setConfigs(newConfigs)
    setEnabled(newEnabled)
    setLoading(false)
  }

  function toggle(rol: RolKey, screenId: string) {
    setEnabled((prev) => {
      const next = new Set(prev[rol])
      next.has(screenId) ? next.delete(screenId) : next.add(screenId)
      return { ...prev, [rol]: next }
    })
  }

  async function save(rol: RolKey) {
    setSaving(rol)
    // Generar pantallas_json manteniendo el orden del catálogo
    const pantallas = CATALOG
      .filter((s) => enabled[rol].has(s.id) && s.routes[rol])
      .map((s)  => ({ nombre: s.label, ruta: s.routes[rol]!, icono: s.icon }))

    const { error } = await supabase
      .from('configuracion_roles')
      .update({ pantallas_json: pantallas })
      .eq('rol', rol)

    if (error) {
      showToast('Error al guardar: ' + error.message, 'danger')
    } else {
      showToast(`Rol "${configs[rol]?.etiqueta}" actualizado`, 'success')
      setConfigs((prev) => prev[rol] ? { ...prev, [rol]: { ...prev[rol]!, pantallas_json: pantallas } } : prev)
    }
    setSaving(null)
  }

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">🔑 Pantallas por rol</h1>
        <p className="text-sm text-gray-500 mt-1">
          Activa o desactiva las pantallas que ve cada rol en su menú lateral.
          Las pantallas en gris no están disponibles para ese rol.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {(['superadmin', 'admin', 'supervisor', 'empleado'] as RolKey[]).map((rol) => {
          const meta    = ROL_META[rol]
          const config  = configs[rol]
          const active  = enabled[rol]
          const isSaving = saving === rol

          return (
            <div key={rol} className="bg-white rounded-xl border border-gray-200 overflow-hidden flex flex-col shadow-sm">
              {/* Header */}
              <div className={`px-4 py-3 border-b ${meta.colorHeader} flex items-center gap-3`}>
                <span className="text-2xl">{meta.icon}</span>
                <div>
                  <p className="font-semibold text-gray-900 text-sm">{config?.etiqueta ?? rol}</p>
                  <p className="text-xs text-gray-500">{active.size} pantallas activas</p>
                </div>
              </div>

              {/* Lista del catálogo: solo pantallas disponibles para este rol */}
              <div className="flex-1 px-3 py-2 space-y-0.5">
                {CATALOG.filter((s) => !!s.routes[rol]).map((screen) => {
                  const checked = active.has(screen.id)
                  return (
                    <label
                      key={screen.id}
                      className="flex items-center gap-3 px-2 py-2 rounded-lg cursor-pointer hover:bg-gray-50 transition-colors"
                    >
                      <input
                        type="checkbox"
                        className={`w-4 h-4 rounded ${meta.colorCheck}`}
                        checked={checked}
                        onChange={() => toggle(rol, screen.id)}
                      />
                      <span className="text-base w-5 text-center shrink-0">{screen.icon}</span>
                      <span className="text-sm text-gray-700">{screen.label}</span>
                    </label>
                  )
                })}
              </div>

              {/* Footer: guardar */}
              <div className="px-4 py-3 border-t border-gray-100">
                <button
                  onClick={() => save(rol)}
                  disabled={isSaving}
                  className={`w-full py-2 rounded-lg text-white text-sm font-medium transition-colors ${meta.colorBtn} disabled:opacity-60`}
                >
                  {isSaving ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-5 p-4 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
        <strong>Nota:</strong> Los cambios se aplican la próxima vez que el usuario inicie sesión.
        Las pantallas en gris no tienen ruta definida para ese rol.
      </div>
    </div>
  )
}
