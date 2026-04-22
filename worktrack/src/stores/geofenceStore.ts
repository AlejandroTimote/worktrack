import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import type { Database } from '../types/supabase'

type Geofence = Database['public']['Tables']['zonas_gps']['Row']

interface GeofenceState {
  geofences: Geofence[]
  loading: boolean
  error: string | null
  fetchGeofences: () => Promise<void>
  createGeofence: (data: Omit<Geofence, 'id' | 'creado_en'>) => Promise<Geofence>
  updateGeofence: (id: string, data: Partial<Omit<Geofence, 'id' | 'creado_en' | 'empresa_id'>>) => Promise<void>
  deleteGeofence: (id: string) => Promise<void>
  toggleActive: (id: string, isActive: boolean) => Promise<void>
}

export const useGeofenceStore = create<GeofenceState>((set, get) => ({
  geofences: [],
  loading: false,
  error: null,

  fetchGeofences: async () => {
    set({ loading: true, error: null })
    const { data, error } = await supabase
      .from('zonas_gps')
      .select('*')
      .order('creado_en', { ascending: false })

    if (error) { set({ error: error.message, loading: false }); return }
    set({ geofences: data ?? [], loading: false })
  },

  createGeofence: async (data) => {
    const { data: created, error } = await supabase
      .from('zonas_gps')
      .insert(data)
      .select()
      .single()

    if (error || !created) throw error ?? new Error('No se pudo crear el geofence')
    set((s) => ({ geofences: [created, ...s.geofences] }))
    return created
  },

  updateGeofence: async (id, data) => {
    const { error } = await supabase.from('zonas_gps').update(data).eq('id', id)
    if (error) throw error
    set((s) => ({
      geofences: s.geofences.map((g) => (g.id === id ? { ...g, ...data } : g)),
    }))
  },

  deleteGeofence: async (id) => {
    const { error } = await supabase.from('zonas_gps').delete().eq('id', id)
    if (error) throw error
    set((s) => ({ geofences: s.geofences.filter((g) => g.id !== id) }))
  },

  toggleActive: async (id, isActive) => {
    await get().updateGeofence(id, { activo: isActive })
  },
}))
