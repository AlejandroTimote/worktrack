/**
 * AppLayout.tsx
 * -------------
 * Layout raíz para usuarios autenticados (admin, supervisor, empleado, superadmin).
 *
 * Responsabilidades:
 * - Persistir el estado del sidebar en localStorage.
 * - Registrar el token push FCM/APNs al iniciar.
 * - Ejecutar el temporizador de inactividad (5 min → cierre de sesión automático).
 * - Mostrar un aviso en pantalla 60 segundos antes de cerrar por inactividad.
 * - Proporcionar el punto de inserción para las rutas hijo via <Outlet />.
 *
 * Conexiones:
 * - Sidebar.tsx              → recibe collapsed + onToggle.
 * - useInactivityTimeout.ts  → cierra sesión tras inactividad.
 * - registerPushToken()      → lib/pushNotifications.ts.
 * - React Router <Outlet>    → renderiza la página activa.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { registerPushToken } from '../../lib/pushNotifications'
import { useAuthStore } from '../../stores/authStore'

const SIDEBAR_KEY       = 'worktrack_sidebar_collapsed'
const TIMEOUT_MS        = 5 * 60 * 1000   // 5 minutos de inactividad
const WARNING_BEFORE_MS = 60 * 1000        // avisar 60 s antes
const EVENTS: (keyof WindowEventMap)[] = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click']

export function AppLayout() {
  const signOut = useAuthStore((s) => s.signOut)

  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === 'true')
  const [showWarning, setShowWarning] = useState(false)
  const [countdown, setCountdown]     = useState(60)

  const logoutTimer  = useRef<ReturnType<typeof setTimeout> | null>(null)
  const warningTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => { localStorage.setItem(SIDEBAR_KEY, String(collapsed)) }, [collapsed])

  useEffect(() => {
    registerPushToken().catch((err) => console.warn('[AppLayout] Push token no registrado:', err))
  }, [])

  /** Limpia todos los timers activos */
  const clearTimers = useCallback(() => {
    if (logoutTimer.current)  clearTimeout(logoutTimer.current)
    if (warningTimer.current) clearTimeout(warningTimer.current)
    if (countdownRef.current) clearInterval(countdownRef.current)
    logoutTimer.current  = null
    warningTimer.current = null
    countdownRef.current = null
  }, [])

  /** Reinicia el temporizador de inactividad */
  const resetTimer = useCallback(() => {
    clearTimers()
    setShowWarning(false)

    // Aviso visual 60 s antes de cerrar sesión
    warningTimer.current = setTimeout(() => {
      setShowWarning(true)
      setCountdown(60)
      countdownRef.current = setInterval(() => {
        setCountdown((c) => (c > 0 ? c - 1 : 0))
      }, 1_000)
    }, TIMEOUT_MS - WARNING_BEFORE_MS)

    // Cierre de sesión
    logoutTimer.current = setTimeout(() => {
      clearTimers()
      signOut()
    }, TIMEOUT_MS)
  }, [clearTimers, signOut])

  // Montar listeners de actividad
  useEffect(() => {
    resetTimer()
    const onActivity = () => resetTimer()
    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))
    return () => {
      clearTimers()
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity))
    }
  }, [resetTimer, clearTimers])

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />

      <main className="flex-1 overflow-y-auto relative">
        <Outlet />

        {/* Banner de aviso de inactividad */}
        {showWarning && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-4
                          bg-amber-50 border border-amber-300 text-amber-900 rounded-xl
                          shadow-lg px-5 py-3 text-sm max-w-sm w-full">
            <span className="text-xl shrink-0">⏳</span>
            <div className="flex-1">
              <p className="font-semibold">Sesión por expirar</p>
              <p className="text-xs text-amber-700">
                Cierre automático en <strong>{countdown}s</strong> por inactividad.
                Mueve el ratón o pulsa una tecla para continuar.
              </p>
            </div>
            <button
              onClick={resetTimer}
              className="shrink-0 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              Continuar
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
