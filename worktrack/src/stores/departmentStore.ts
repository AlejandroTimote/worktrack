import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import { useAuthStore } from './authStore'

export interface Department {
  id:         string
  nombre:     string
  empresa_id: string
  creado_en?: string
}

interface DepartmentState {
  departments: Department[]
  loading:     boolean
  error:       string | null
  fetchDepartments:  () => Promise<void>
  createDepartment:  (nombre: string) => Promise<void>
  updateDepartment:  (id: string, nombre: string) => Promise<void>
  deleteDepartment:  (id: string) => Promise<void>
}

export const useDepartmentStore = create<DepartmentState>((set, get) => ({
  departments: [],
  loading:     false,
  error:       null,

  fetchDepartments: async () => {
    const user = useAuthStore.getState().user
    if (!user) return
    set({ loading: true, error: null })
    const { data, error } = await supabase
      .from('departamentos')
      .select('*')
      .eq('empresa_id', user.profile.empresa_id)
      .order('nombre')
    if (error) { set({ error: error.message, loading: false }); return }
    set({ departments: (data ?? []) as Department[], loading: false })
  },

  createDepartment: async (nombre) => {
    const user = useAuthStore.getState().user
    if (!user) throw new Error('No autenticado')
    const { data, error } = await supabase
      .from('departamentos')
      .insert({ nombre: nombre.trim(), empresa_id: user.profile.empresa_id })
      .select()
      .single()
    if (error) throw new Error(error.message)
    set((s) => ({ departments: [...s.departments, data as Department].sort((a, b) => a.nombre.localeCompare(b.nombre)) }))
  },

  updateDepartment: async (id, nombre) => {
    const { data, error } = await supabase
      .from('departamentos')
      .update({ nombre: nombre.trim() })
      .eq('id', id)
      .select()
      .single()
    if (error) throw new Error(error.message)
    set((s) => ({
      departments: s.departments
        .map((d) => d.id === id ? { ...d, nombre: (data as Department).nombre } : d)
        .sort((a, b) => a.nombre.localeCompare(b.nombre)),
    }))
  },

  deleteDepartment: async (id) => {
    const { error } = await supabase.from('departamentos').delete().eq('id', id)
    if (error) throw new Error(error.message)
    set((s) => ({ departments: s.departments.filter((d) => d.id !== id) }))
  },
}))
