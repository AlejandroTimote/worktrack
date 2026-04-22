/**
 * useInactivityTimeout.ts
 * -----------------------
 * Cierra la sesión automáticamente tras un período de inactividad.
 * Se considera actividad: movimiento del ratón, teclas, clics,
 * scroll y toque en pantalla (móvil).
 *
 * Se monta en AppLayout para que cubra todas las rutas protegidas.
 * Cuando el temporizador expira, muestra un aviso breve en consola
 * y llama a signOut() del authStore.
 *
 * @param timeoutMs  Milisegundos de inactividad antes de cerrar sesión (default: 5 min)
 */

import { useEffect, useRef, useCallback } from 'react'
import { useAuthStore } from '../stores/authStore'

const DEFAULT_TIMEOUT = 5 * 60 * 1000 // 5 minutos

const EVENTS: (keyof WindowEventMap)[] = [
  'mousemove',
  'mousedown',
  'keydown',
  'touchstart',
  'scroll',
  'click',
]

export function useInactivityTimeout(timeoutMs: number = DEFAULT_TIMEOUT) {
  const signOut  = useAuthStore((s) => s.signOut)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const reset = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      console.warn('[WorkTrack] Sesión cerrada por inactividad.')
      signOut()
    }, timeoutMs)
  }, [signOut, timeoutMs])

  useEffect(() => {
    // Arrancar el temporizador al montar
    reset()

    // Reiniciar en cada evento de actividad
    const handleActivity = () => reset()
    EVENTS.forEach((e) => window.addEventListener(e, handleActivity, { passive: true }))

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      EVENTS.forEach((e) => window.removeEventListener(e, handleActivity))
    }
  }, [reset])
}
