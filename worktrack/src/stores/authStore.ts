/**
 * authStore.ts
 * ------------
 * Store global de autenticación (Zustand).
 * Gestiona la sesión de Supabase Auth, el perfil del usuario y el estado de carga.
 *
 * Ciclo de vida:
 *   useAuth.ts → getSession() → setSession() → loadProfile() → user poblado.
 *   onAuthStateChange → setSession() → loadProfile() en cada cambio de sesión.
 *
 * Conexiones:
 *   - useAuth.ts         → inicializa la sesión en el mount de App.tsx.
 *   - ProtectedRoute.tsx → lee `user` y `loading` para proteger rutas.
 *   - RoleRouter (App.tsx) → lee `es_super_admin` para redirigir a /superadmin.
 *   - AppLayout.tsx      → signOut() + registro de push notifications.
 *   - Tabla perfiles     → fuente de verdad del rol, empresa y es_super_admin.
 */

import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import type { AuthUser, Profile } from '../types'
import type { Session } from '@supabase/supabase-js'

export interface RoleNavItem {
  to:    string
  label: string
  icon:  string
}

interface AuthState {
  /** Sesión JWT activa de Supabase; null si no hay sesión */
  session: Session | null
  /** Datos del usuario + perfil de la tabla perfiles; null si no autenticado */
  user: AuthUser | null
  /** true durante la inicialización o carga del perfil */
  loading: boolean
  /** Pantallas configuradas para el rol del usuario (desde configuracion_roles) */
  navItems: RoleNavItem[]

  setSession: (session: Session | null) => void
  loadProfile: () => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  user: null,
  loading: true,
  navItems: [],

  /**
   * Guarda la sesión activa en el store.
   * Llamado por useAuth.ts desde getSession() y onAuthStateChange.
   * No carga el perfil directamente; useAuth.ts lo hace después para
   * evitar llamadas duplicadas en la inicialización.
   */
  setSession: (session) => {
    set({ session })
  },

  /**
   * Carga el perfil del usuario autenticado desde la tabla perfiles.
   * Incluye: rol, empresa_id, es_super_admin, activo, huella_dispositivo.
   * Si falla, limpia `user` y detiene el spinner de carga.
   *
   * El perfil determina qué rutas están accesibles y qué layout se muestra:
   * - es_super_admin=true → /superadmin (SuperAdminDashboard)
   * - rol='admin'         → /admin (AdminDashboard + gestión)
   * - rol='supervisor'    → /supervisor
   * - rol='empleado'      → /employee (ClockPage)
   */
  loadProfile: async () => {
    const { session } = get()
    if (!session?.user) {
      set({ user: null, loading: false })
      return
    }

    const { data: profile, error } = await supabase
      .from('perfiles')
      .select('*')
      .eq('id', session.user.id)
      .single()

    if (error || !profile) {
      console.error('[authStore] Error cargando perfil:', error?.message)
      set({ user: null, loading: false })
      return
    }

    // Cargar pantallas configuradas desde configuracion_roles
    // superadmin usa la fila 'superadmin'; los demás usan su rol
    const rolKey = profile.es_super_admin ? 'superadmin' : profile.rol
    let navItems: RoleNavItem[] = []
    const { data: rolConfig } = await supabase
      .from('configuracion_roles')
      .select('pantallas_json')
      .eq('rol', rolKey)
      .single()
    if (rolConfig?.pantallas_json) {
      navItems = (rolConfig.pantallas_json as { nombre: string; ruta: string; icono: string }[])
        .map((p) => ({ to: p.ruta, label: p.nombre, icon: p.icono }))
    }

    set({
      user: {
        id: session.user.id,
        email: session.user.email ?? '',
        profile: profile as Profile,
      },
      navItems,
      loading: false,
    })
  },

  /**
   * Inicia sesión con email y contraseña.
   * Supabase dispara onAuthStateChange → useAuth.ts → setSession + loadProfile.
   * Lanza la excepción de Supabase si las credenciales son incorrectas
   * (manejada en LoginPage.tsx para mostrar el mensaje al usuario).
   */
  signIn: async (email, password) => {
    set({ loading: true })
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      set({ loading: false })
      throw error
    }
    if (data.user) {
      supabase.from('registros_auditoria').insert({
        usuario_id:    data.user.id,
        usuario_email: data.user.email ?? email,
        accion:        'login',
        entidad:       'sistema',
        descripcion:   'Inicio de sesión',
      }).then(() => {}).catch(() => {})
    }
  },

  /**
   * Cierra la sesión del usuario.
   * Limpia el estado local primero (respuesta inmediata en UI),
   * luego realiza limpieza asíncrona (auditoría, push token, JWT).
   */
  signOut: async () => {
    const { session } = get()

    // Mostrar spinner durante el logout para evitar cualquier flash de contenido protegido
    set({ loading: true })

    // Fire-and-forget: auditoría y push token (no bloquean el logout)
    if (session?.user) {
      void supabase.from('registros_auditoria').insert({
        usuario_id:    session.user.id,
        usuario_email: session.user.email ?? '',
        accion:        'logout',
        entidad:       'sistema',
        descripcion:   'Cierre de sesión',
      })
    }
    import('../lib/pushNotifications')
      .then(({ removePushToken }) => removePushToken())
      .catch(() => {})

    // Revocar JWT y limpiar localStorage de Supabase PRIMERO.
    // onAuthStateChange(SIGNED_OUT) dispara y useAuth.ts limpia el store.
    // Si falla (sin red), forzamos la limpieza manual.
    await supabase.auth.signOut().catch(() => {
      set({ session: null, user: null, loading: false })
    })
  },
}))
