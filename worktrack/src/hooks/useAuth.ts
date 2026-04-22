/**
 * useAuth.ts
 * ----------
 * Hook que inicializa la sesión de Supabase y se suscribe a cambios de auth.
 * Se llama una sola vez en App.tsx, garantizando que el authStore siempre
 * refleje el estado real del JWT antes de que cualquier ruta se renderice.
 *
 * Flujo de inicialización:
 * 1. getSession() → recupera la sesión persistida en localStorage por Supabase.
 * 2. setSession() → actualiza authStore.session.
 * 3. loadProfile() → carga el perfil desde la tabla profiles (rol, is_super_admin, etc.).
 *
 * Flujo de cambios en caliente (login, logout, refresh):
 * - onAuthStateChange dispara cada vez que el JWT cambia o expira.
 * - SIGNED_IN → carga el perfil del nuevo usuario.
 * - SIGNED_OUT → limpia user y loading en el store.
 *
 * Conexiones:
 * - authStore.ts  → setSession(), loadProfile() actualizan el estado global.
 * - App.tsx       → llama a useAuth() en el componente raíz.
 * - ProtectedRoute.tsx → lee `loading` y `user` del authStore resultante.
 */

import { useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../stores/authStore'

export function useAuth() {
  const { session, user, loading, setSession, loadProfile, signIn, signOut } =
    useAuthStore()

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      if (session) {
        loadProfile()
      } else {
        useAuthStore.setState({ loading: false })
      }
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session)
        if (session) {
          loadProfile()
        } else {
          useAuthStore.setState({ user: null, loading: false })
        }
      }
    )

    // Revalida la sesión cuando la página se restaura desde BFCache (back button)
    // o cuando la pestaña/PWA vuelve a primer plano tras un logout en otra pestaña.
    const revalidate = async (event?: PageTransitionEvent) => {
      if (event && !event.persisted) return  // pageshow normal, no BFCache
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        useAuthStore.setState({ session: null, user: null, loading: false })
      }
    }
    const onVisibility = () => { if (document.visibilityState === 'visible') revalidate() }

    window.addEventListener('pageshow', revalidate)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      subscription.unsubscribe()
      window.removeEventListener('pageshow', revalidate)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return { session, user, loading, signIn, signOut }
}
