import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { clsx } from 'clsx'
import { useAuthStore } from '../../stores/authStore'
import type { UserRole } from '../../types'

interface NavItem {
  to: string
  label: string
  icon: string
}

/** Menú exclusivo del super admin (dueño de la plataforma WorkTrack) */
const SUPERADMIN_NAV: NavItem[] = [
  { to: '/superadmin',            label: 'Plataforma', icon: '▦'  },
  { to: '/superadmin/companies',  label: 'Empresas',   icon: '🏢' },
  { to: '/superadmin/planes',     label: 'Planes',     icon: '💳' },
  { to: '/superadmin/users',      label: 'Usuarios',   icon: '👥' },
  { to: '/superadmin/roles',      label: 'Roles',      icon: '🔑' },
  { to: '/superadmin/auditoria',  label: 'Auditoría',  icon: '📋' },
]

const NAV_ITEMS: Record<UserRole, NavItem[]> = {
  admin: [
    { to: '/admin',              label: 'Resumen',     icon: '▦'  },
    { to: '/admin/employees',    label: 'Empleados',   icon: '👥' },
    { to: '/admin/shifts',       label: 'Horarios',    icon: '🕐' },
    { to: '/admin/geofences',    label: 'Zonas GPS',   icon: '📍' },
    { to: '/admin/attendance',   label: 'Asistencia',  icon: '📋' },
    { to: '/admin/alerts',       label: 'Alertas',     icon: '🔔' },
    { to: '/admin/chat',         label: 'Mensajes',    icon: '💬' },
    { to: '/admin/reports',      label: 'Reportes',    icon: '📊' },
    { to: '/admin/corrections',  label: 'Correcciones', icon: '🔏' },
    { to: '/admin/subscription', label: 'Suscripción', icon: '💳' },
  ],
  supervisor: [
    { to: '/supervisor',            label: 'Mi equipo',  icon: '👥' },
    { to: '/supervisor/attendance', label: 'Asistencia', icon: '📋' },
    { to: '/supervisor/alerts',     label: 'Alertas',    icon: '🔔' },
    { to: '/supervisor/chat',       label: 'Mensajes',   icon: '💬' },
  ],
  empleado: [
    { to: '/employee',         label: 'Fichar',       icon: '⏱'  },
    { to: '/employee/history', label: 'Mi historial', icon: '📋' },
    { to: '/employee/chat',    label: 'Mensajes',     icon: '💬' },
  ],
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin:      'Administrador',
  supervisor: 'Supervisor',
  empleado:   'Empleado',
}

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const { user, signOut, navItems } = useAuthStore()
  const [signingOut, setSigningOut] = useState(false)

  const isSuperAdmin = user?.profile.es_super_admin ?? false
  const role         = user?.profile.rol ?? 'empleado'
  // Usar navItems del DB si están disponibles; si no, fallback al hardcoded
  const items        = navItems.length > 0
    ? navItems
    : (isSuperAdmin ? SUPERADMIN_NAV : NAV_ITEMS[role])
  const roleLabel    = isSuperAdmin ? 'Super Admin' : ROLE_LABELS[role]

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <aside
      className={clsx(
        'flex flex-col bg-gray-900 text-white transition-all duration-200 shrink-0',
        collapsed ? 'w-16' : 'w-60'
      )}
    >
      {/* Logo + toggle */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-gray-700">
        {!collapsed && (
          <span className="font-bold text-lg text-white tracking-tight">WorkTrack</span>
        )}
        <button
          onClick={onToggle}
          className="p-1.5 rounded-lg hover:bg-gray-700 text-gray-400 hover:text-white transition-colors ml-auto"
          title={collapsed ? 'Expandir menú' : 'Colapsar menú'}
        >
          {collapsed ? '▶' : '◀'}
        </button>
      </div>

      {/* Perfil */}
      {!collapsed && user && (
        <div className="px-4 py-3 border-b border-gray-700">
          <p className="text-xs text-gray-400">{roleLabel}</p>
          <p className="text-sm font-medium text-white truncate">{user.profile.nombre_completo}</p>
          {isSuperAdmin && (
            <span className="mt-1 inline-block px-1.5 py-0.5 bg-yellow-500 text-yellow-900 text-xs font-bold rounded">
              PLATAFORMA
            </span>
          )}
        </div>
      )}

      {/* Navegación */}
      <nav className="flex-1 py-3 overflow-y-auto">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={
              item.to === '/admin' ||
              item.to === '/supervisor' ||
              item.to === '/employee' ||
              item.to === '/superadmin'
            }
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-3 px-4 py-2.5 text-sm transition-colors',
                isActive
                  ? 'bg-primary-600 text-white'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-white'
              )
            }
          >
            <span className="text-base w-5 text-center shrink-0">{item.icon}</span>
            {!collapsed && <span className="truncate">{item.label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Cerrar sesión */}
      <div className="border-t border-gray-700 p-3">
        <button
          onClick={handleSignOut}
          disabled={signingOut}
          className={clsx(
            'flex items-center gap-3 w-full px-2 py-2 text-sm rounded-lg transition-colors',
            signingOut
              ? 'text-gray-600 cursor-not-allowed'
              : 'text-gray-400 hover:bg-gray-800 hover:text-white'
          )}
          title="Cerrar sesión"
        >
          {signingOut ? (
            <span className="w-5 flex items-center justify-center shrink-0">
              <span className="h-3.5 w-3.5 border-2 border-gray-500 border-t-transparent rounded-full animate-spin" />
            </span>
          ) : (
            <span className="w-5 text-center text-base shrink-0">↩</span>
          )}
          {!collapsed && <span>{signingOut ? 'Cerrando...' : 'Cerrar sesión'}</span>}
        </button>
      </div>
    </aside>
  )
}
