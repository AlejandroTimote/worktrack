/**
 * App.tsx — Enrutador raíz de WorkTrack
 * --------------------------------------
 * Define todas las rutas de la aplicación usando React Router v6 con rutas anidadas.
 * Cada bloque de rutas está protegido por ProtectedRoute con el rol correspondiente.
 *
 * Jerarquía de rutas:
 *   Públicas    → /login, /register, /forgot-password, /reset-password
 *   Raíz (/)    → ProtectedRoute + RoleRouter (redirect según rol/es_super_admin)
 *   /superadmin → requireSuperAdmin=true (solo perfiles.es_super_admin=true)
 *   /admin      → allowedRoles=['admin'] + AppLayout con Outlet
 *   /supervisor → allowedRoles=['supervisor'] + AppLayout
 *   /employee   → allowedRoles=['empleado'] + AppLayout
 *
 * Conexiones:
 * - useAuth.ts          → inicializa sesión antes del primer render.
 * - ProtectedRoute.tsx  → guarda cada bloque de rutas.
 * - AppLayout.tsx       → sidebar + Outlet + registro push notifications.
 * - ToastProvider       → sistema de notificaciones in-app (wrappea todo).
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { useAuthStore } from './stores/authStore'
import { ProtectedRoute } from './components/auth/ProtectedRoute'
import { AppLayout } from './components/layout/AppLayout'

// Auth
import { LoginPage } from './pages/auth/LoginPage'
import { RegisterPage } from './pages/auth/RegisterPage'
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage'
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage'

// Admin
import { AdminDashboard } from './pages/admin/AdminDashboard'
import { EmployeesPage } from './pages/admin/EmployeesPage'
import { ShiftsPage } from './pages/admin/ShiftsPage'
import { AttendancePage } from './pages/admin/AttendancePage'
import { AlertsPage } from './pages/admin/AlertsPage'
import { GeofencesPage } from './pages/admin/GeofencesPage'
import { CorrectionsPage } from './pages/admin/CorrectionsPage'
import { SubscriptionPage } from './pages/admin/SubscriptionPage'
import { DepartmentsPage } from './pages/admin/DepartmentsPage'

// Supervisor
import { SupervisorDashboard } from './pages/supervisor/SupervisorDashboard'
import { SupervisorAttendancePage } from './pages/supervisor/AttendancePage'
import { SupervisorAlertsPage } from './pages/supervisor/AlertsPage'

// Employee
import { ClockPage } from './pages/employee/ClockPage'
import { EmployeeHistoryPage } from './pages/employee/HistoryPage'

// Compartidas
import { ChatPage } from './pages/chat/ChatPage'
import { ReportsPage } from './pages/admin/ReportsPage'

// Super Admin
import { SuperAdminDashboard } from './pages/superadmin/SuperAdminDashboard'
import { CompaniesPage }       from './pages/superadmin/CompaniesPage'
import { UsersPage }           from './pages/superadmin/UsersPage'
import { PlanesPage }          from './pages/superadmin/PlanesPage'
import { RolesPage }           from './pages/superadmin/RolesPage'
import { AuditoriaPage }       from './pages/superadmin/AuditoriaPage'

import { ChangePasswordPage } from './pages/auth/ChangePasswordPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ToastProvider } from './components/ui/Toast'

/**
 * RoleRouter — Redirect inteligente desde la ruta raíz ("/").
 * Lee el perfil del usuario autenticado y redirige según su rol.
 * El flag es_super_admin tiene prioridad sobre el rol normal.
 *
 * Conexión: authStore.ts (useAuthStore) → user.profile.rol + es_super_admin
 */
function RoleRouter() {
  const { user } = useAuthStore()
  if (!user) return null

  // Super admin va a su propio panel (independiente de la empresa)
  if (user.profile.es_super_admin) return <Navigate to="/superadmin" replace />

  switch (user.profile.rol) {
    case 'admin':      return <Navigate to="/admin" replace />
    case 'supervisor': return <Navigate to="/supervisor" replace />
    case 'empleado':   return <Navigate to="/employee" replace />
    default:           return <Navigate to="/login" replace />
  }
}

export default function App() {
  // Inicializar sesión y suscribirse a cambios de auth (useAuth.ts)
  useAuth()

  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          {/* ── Rutas públicas ─────────────────────────────── */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          {/* ── Cambio obligatorio de contraseña ──────────────── */}
          <Route
            path="/change-password"
            element={<ProtectedRoute skipPasswordCheck><ChangePasswordPage /></ProtectedRoute>}
          />

          {/* ── Redirect raíz según rol ─────────────────────── */}
          <Route path="/" element={<ProtectedRoute><RoleRouter /></ProtectedRoute>} />

          {/* ── Super Admin (multi-tenant) ──────────────────── */}
          <Route
            path="/superadmin"
            element={<ProtectedRoute requireSuperAdmin><AppLayout /></ProtectedRoute>}
          >
            <Route index element={<SuperAdminDashboard />} />
            <Route path="companies" element={<CompaniesPage />} />
            <Route path="planes"    element={<PlanesPage />} />
            <Route path="users"     element={<UsersPage />} />
            <Route path="roles"     element={<RolesPage />} />
            <Route path="auditoria" element={<AuditoriaPage />} />
          </Route>

          {/* ── Admin de empresa ────────────────────────────── */}
          <Route
            path="/admin"
            element={<ProtectedRoute allowedRoles={['admin']}><AppLayout /></ProtectedRoute>}
          >
            <Route index element={<AdminDashboard />} />
            <Route path="employees" element={<EmployeesPage />} />
            <Route path="departments" element={<DepartmentsPage />} />
            <Route path="shifts" element={<ShiftsPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="alerts" element={<AlertsPage />} />
            <Route path="geofences" element={<GeofencesPage />} />
            <Route path="corrections" element={<CorrectionsPage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="subscription" element={<SubscriptionPage />} />
          </Route>

          {/* ── Supervisor ──────────────────────────────────── */}
          <Route
            path="/supervisor"
            element={<ProtectedRoute allowedRoles={['supervisor']}><AppLayout /></ProtectedRoute>}
          >
            <Route index element={<SupervisorDashboard />} />
            <Route path="attendance" element={<SupervisorAttendancePage />} />
            <Route path="alerts" element={<SupervisorAlertsPage />} />
            <Route path="chat" element={<ChatPage />} />
          </Route>

          {/* ── Empleado ────────────────────────────────────── */}
          <Route
            path="/employee"
            element={<ProtectedRoute allowedRoles={['empleado']}><AppLayout /></ProtectedRoute>}
          >
            <Route index element={<ClockPage />} />
            <Route path="history" element={<EmployeeHistoryPage />} />
            <Route path="chat" element={<ChatPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  )
}
