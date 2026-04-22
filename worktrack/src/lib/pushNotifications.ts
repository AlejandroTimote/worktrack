/**
 * lib/pushNotifications.ts
 * -------------------------
 * Wrapper para notificaciones push multiplataforma.
 *
 * - Nativo (Android/iOS): usa @capacitor/push-notifications con FCM/APNs.
 * - Web: usa la Notifications API del navegador (in-app toasts, no push real).
 *
 * Flujo de uso:
 * 1. AppLayout llama a registerPushToken() al iniciar sesión.
 * 2. El token obtenido se guarda en la tabla tokens_notificacion (Supabase).
 * 3. La Edge Function send-alert lo lee para enviar mensajes.
 *
 * Conexiones:
 * - Tabla tokens_notificacion (Supabase): almacena el token por usuario/plataforma.
 * - AppLayout.tsx: llama a registerPushToken() en el mount del layout.
 * - Edge Function send-alert: consume los tokens para enviar notificaciones.
 */

import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from './supabase'

/** Plataforma del dispositivo actual */
function getPlatform(): 'ios' | 'android' | 'web' {
  const p = Capacitor.getPlatform()
  if (p === 'ios') return 'ios'
  if (p === 'android') return 'android'
  return 'web'
}

/**
 * Guarda o actualiza el token push del usuario en la tabla tokens_notificacion.
 * Usa UPSERT (INSERT ON CONFLICT UPDATE) para mantener solo el último token.
 *
 * @param token    - Token FCM o APNs obtenido del dispositivo
 * @param plataforma - Plataforma detectada: 'ios' | 'android' | 'web'
 */
async function savePushToken(token: string, plataforma: 'ios' | 'android' | 'web'): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return

  // Obtener empresa_id del perfil (necesario para el campo NOT NULL)
  const { data: profile } = await supabase
    .from('perfiles')
    .select('empresa_id')
    .eq('id', user.id)
    .single()

  if (!profile) return

  const { error } = await supabase
    .from('tokens_notificacion')
    .upsert(
      { usuario_id: user.id, empresa_id: profile.empresa_id, token, plataforma },
      { onConflict: 'usuario_id,plataforma' }
    )

  if (error) {
    console.error('[PushNotifications] Error guardando token:', error.message)
  }
}

/**
 * Elimina el token push del usuario al cerrar sesión.
 * Evita enviar notificaciones a sesiones cerradas.
 * Llamado desde authStore.signOut().
 */
export async function removePushToken(): Promise<void> {
  const plataforma = getPlatform()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return

  await supabase
    .from('tokens_notificacion')
    .delete()
    .eq('usuario_id', user.id)
    .eq('plataforma', plataforma)
}

/**
 * Solicita permisos y registra el token push del dispositivo.
 *
 * En nativo: usa Capacitor PushNotifications.
 * En web: usa Notification API del navegador (solo permisos, sin token FCM real).
 *
 * Los listeners de notificaciones se configuran aquí:
 * - registration: token obtenido → guardado en Supabase.
 * - pushNotificationReceived: notificación mientras la app está en primer plano.
 * - pushNotificationActionPerformed: usuario toca la notificación.
 *
 * @returns true si se obtuvo permiso, false si se denegó.
 */
export async function registerPushToken(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    // En web: solicitar permiso del navegador para notificaciones in-app
    if ('Notification' in window) {
      const permission = await Notification.requestPermission()
      return permission === 'granted'
    }
    return false
  }

  try {
    // Paso 1: Verificar permisos actuales
    const current = await PushNotifications.checkPermissions()

    let granted = current.receive === 'granted'

    // Paso 2: Solicitar si aún no se ha concedido
    if (current.receive !== 'granted') {
      const result = await PushNotifications.requestPermissions()
      granted = result.receive === 'granted'
    }

    if (!granted) {
      console.warn('[PushNotifications] Permiso denegado por el usuario.')
      return false
    }

    // Paso 3: Registrar con FCM/APNs → dispara el evento 'registration'
    await PushNotifications.register()

    const plataforma = getPlatform()

    // Paso 4: Escuchar el token una vez registrado
    PushNotifications.addListener('registration', async (tokenData) => {
      await savePushToken(tokenData.value, plataforma)
    })

    // Paso 5: Manejar notificaciones recibidas en primer plano
    PushNotifications.addListener('pushNotificationReceived', (notification) => {
      console.info('[PushNotifications] Notificación recibida en foreground:', notification.title)
      // Las notificaciones en primer plano se muestran como toasts (ver useRealtime.ts)
    })

    // Paso 6: Manejar tap del usuario en la notificación (app en background)
    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action.notification.data as Record<string, string>
      // Deep link: si viene con 'route', navegar a esa ruta
      if (data?.route) {
        window.location.hash = data.route
      }
    })

    return true
  } catch (err) {
    console.error('[PushNotifications] Error registrando:', err)
    return false
  }
}
