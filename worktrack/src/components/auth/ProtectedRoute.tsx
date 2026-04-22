/**
 * ProtectedRoute.tsx
 * ------------------
 * Guardia de rutas para usuarios autenticados con control de roles.
 *
 * Flujo de evaluación:
 * 1. loading=true  → spinner (authStore.loadProfile() aún no termina).
 * 2. user=null     → redirect a /login.
 * 3. requireSuperAdmin=true y no is_super_admin → redirect a /.
 * 4. allowedRoles definido y rol no incluido → redirect a / (RoleRouter redirige).
 * 5. Todo OK → renderiza children.
 *
 * Conexiones:
 * - authStore.ts (useAuthStore) → provee `user` y `loading`.
 * - App.tsx                    → wrappea todas las rutas protegidas.
 * - RoleRouter (App.tsx)       → maneja el redirect inteligente desde /.
 */

import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '../../stores/authStore'
import type { UserRole } from '../../types'

interface ProtectedRouteProps {
  children: React.ReactNode
  /** Solo roles en esta lista pueden acceder. Sin esta prop: cualquier rol autenticado. */
  allowedRoles?: UserRole[]
  /** Si true, solo super admins (perfiles.es_super_admin=true) pueden acceder */
  requireSuperAdmin?: boolean
  /** Si true, esta ruta está exenta del check de debe_cambiar_clave (es la propia página de cambio) */
  skipPasswordCheck?: boolean
}

export function ProtectedRoute({ children, allowedRoles, requireSuperAdmin, skipPasswordCheck }: ProtectedRouteProps) {
  const { user, loading } = useAuthStore()
  const location = useLocation()

  // Esperar a que authStore.loadProfile() complete antes de evaluar permisos
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Cargando...</p>
        </div>
      </div>
    )
  }

  // Sin sesión activa → redirigir a login
  if (!user) return <Navigate to="/login" replace />

  // Cambio de clave obligatorio: redirigir antes de cualquier otra pantalla
  if (!skipPasswordCheck && user.profile.debe_cambiar_clave && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />
  }

  // Si ya cambió la clave y está en /change-password, redirigir a home
  if (skipPasswordCheck && !user.profile.debe_cambiar_clave) {
    return <Navigate to="/" replace />
  }

  // Panel de super admin: solo usuarios con es_super_admin=true en perfiles
  if (requireSuperAdmin && !user.profile.es_super_admin) {
    return <Navigate to="/" replace />
  }

  // Rutas de rol específico: bloquear acceso de otros roles
  if (allowedRoles && !allowedRoles.includes(user.profile.rol)) {
    return <Navigate to="/" replace />
  }

  return <>{children}</>
}
