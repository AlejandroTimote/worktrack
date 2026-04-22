import { useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../stores/authStore'
import type { Database } from '../types/supabase'

type RegistroAsistencia = Database['public']['Tables']['registros_asistencia']['Row']

interface RealtimeOptions {
  onCheckIn?: (log: RegistroAsistencia & { nombre_empleado?: string }) => void
  onCheckOut?: (log: RegistroAsistencia & { nombre_empleado?: string }) => void
  onFraudAlert?: (log: RegistroAsistencia & { nombre_empleado?: string }) => void
}

/**
 * Hook que suscribe a cambios en tiempo real de registros_asistencia.
 * Usa Supabase Realtime con filtro por empresa_id para aislar tenants.
 * Se desuscribe automáticamente al desmontar el componente.
 */
export function useRealtime({ onCheckIn, onCheckOut, onFraudAlert }: RealtimeOptions) {
  const { user } = useAuthStore()
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)

  useEffect(() => {
    if (!user) return

    const empresaId = user.profile.empresa_id

    // Mantener un cache ligero de nombres de empleados para enriquecer los eventos
    const nameCache = new Map<string, string>()

    async function enrichLog(log: RegistroAsistencia): Promise<RegistroAsistencia & { nombre_empleado?: string }> {
      if (nameCache.has(log.empleado_id)) {
        return { ...log, nombre_empleado: nameCache.get(log.empleado_id) }
      }

      const { data } = await supabase
        .from('perfiles')
        .select('nombre_completo')
        .eq('id', log.empleado_id)
        .single()

      const name = data?.nombre_completo ?? 'Empleado desconocido'
      nameCache.set(log.empleado_id, name)
      return { ...log, nombre_empleado: name }
    }

    const channel = supabase
      .channel(`asistencia:${empresaId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'registros_asistencia',
          filter: `empresa_id=eq.${empresaId}`,
        },
        async (payload) => {
          const log = payload.new as RegistroAsistencia
          const enriched = await enrichLog(log)

          if (log.puntuacion_fraude > 50) {
            onFraudAlert?.(enriched)
          }

          if (log.tipo === 'entrada') {
            onCheckIn?.(enriched)
          } else if (log.tipo === 'salida') {
            onCheckOut?.(enriched)
          }
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.error('[Realtime] Error en el canal de asistencia')
        }
      })

    channelRef.current = channel

    return () => {
      supabase.removeChannel(channel)
      channelRef.current = null
    }
  }, [user?.profile.empresa_id])
}
