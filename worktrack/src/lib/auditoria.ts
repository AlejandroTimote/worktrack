/**
 * auditoria.ts
 * ------------
 * Helper para registrar acciones de auditoría en registros_auditoria.
 * Captura automáticamente:
 *   - usuario autenticado (id + email)
 *   - contexto técnico del cliente (browser, SO, dispositivo, plataforma)
 *
 * Conexiones:
 *   - supabase/migrations/010_audit_plans_roles.sql → tabla registros_auditoria
 *   - supabase/migrations/014_email_and_audit_meta.sql → columna metadatos
 *   - utils/deviceInfo.ts → detección de entorno
 *   - PlanesPage, CompaniesPage, UsersPage, RolesPage → llamadores principales
 */

import { supabase } from './supabase'
import { getDeviceInfo } from '../utils/deviceInfo'

export interface AuditoriaParams {
  accion:            string
  entidad:           string
  registro_id?:      string
  descripcion:       string
  datos_anteriores?: Record<string, unknown>
  datos_nuevos?:     Record<string, unknown>
}

/**
 * Inserta un registro en registros_auditoria con metadatos del cliente.
 * Silent fail: si no hay sesión activa o el insert falla, no bloquea
 * la operación principal.
 */
export async function registrarAuditoria(params: AuditoriaParams): Promise<void> {
  try {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const device = getDeviceInfo()

    await supabase.from('registros_auditoria').insert({
      usuario_id:       user.id,
      usuario_email:    user.email ?? '',
      accion:           params.accion,
      entidad:          params.entidad,
      registro_id:      params.registro_id ?? null,
      descripcion:      params.descripcion,
      datos_anteriores: params.datos_anteriores ?? null,
      datos_nuevos:     params.datos_nuevos ?? null,
      metadatos: {
        navegador:         device.navegador,
        sistema_operativo: device.sistema_operativo,
        tipo_dispositivo:  device.tipo_dispositivo,
        plataforma:        device.plataforma,
        // user_agent completo solo en desarrollo para no saturar la UI
        user_agent: import.meta.env.DEV ? device.user_agent : undefined,
      },
    })
  } catch (err) {
    console.warn('[Auditoría] Error al registrar:', err)
  }
}
