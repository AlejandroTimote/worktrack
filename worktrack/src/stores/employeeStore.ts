import { create } from 'zustand'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { useAuthStore } from './authStore'
import type { Profile } from '../types'

interface CreateEmployeePayload {
  email:          string
  nombre_completo: string
  rol:            'empleado' | 'supervisor'
  departamento_id?: string | null
  telefono?:       string | null
}

interface EmployeeState {
  employees: Profile[]
  loading:   boolean
  error:     string | null
  fetchEmployees:   () => Promise<void>
  createEmployee:   (data: CreateEmployeePayload) => Promise<{ email_enviado: boolean; email_error?: string }>
  resetPassword:    (empleadoId: string) => Promise<{ email_enviado: boolean; email_error?: string }>
  toggleActive:     (id: string, isActive: boolean) => Promise<void>
  updateDepartment: (id: string, departmentId: string | null) => Promise<void>
}

export const useEmployeeStore = create<EmployeeState>((set, get) => ({
  employees: [],
  loading:   false,
  error:     null,

  fetchEmployees: async () => {
    set({ loading: true, error: null })
    const { data, error } = await supabase
      .from('perfiles')
      .select('*')
      .order('nombre_completo')

    if (error) { set({ error: error.message, loading: false }); return }
    set({ employees: (data ?? []) as Profile[], loading: false })
  },

  createEmployee: async (payload) => {
    const user = useAuthStore.getState().user
    if (!user) throw new Error('No autenticado')

    const res = await supabase.functions.invoke('create-user', {
      body: {
        email:           payload.email,
        nombre_completo: payload.nombre_completo,
        rol:             payload.rol,
        empresa_id:      user.profile.empresa_id,
        departamento_id: payload.departamento_id ?? null,
        telefono:        payload.telefono ?? null,
      },
    })

    if (res.error) {
      let msg = res.error.message
      if (res.error instanceof FunctionsHttpError) {
        try { const b = await res.error.context.json(); if (b?.error) msg = b.error } catch { /* ignorar */ }
      }
      throw new Error(msg)
    }
    if (res.data?.error) throw new Error(res.data.error)

    await get().fetchEmployees()
    return {
      email_enviado: res.data?.email_enviado ?? false,
      email_error:   res.data?.email_error,
    }
  },

  resetPassword: async (empleadoId) => {
    const res = await supabase.functions.invoke('reset-password', {
      body: { empleado_id: empleadoId },
    })

    if (res.error) {
      let msg = res.error.message
      if (res.error instanceof FunctionsHttpError) {
        try { const b = await res.error.context.json(); if (b?.error) msg = b.error } catch { /* ignorar */ }
      }
      throw new Error(msg)
    }
    if (res.data?.error) throw new Error(res.data.error)

    return {
      email_enviado: res.data?.email_enviado ?? false,
      email_error:   res.data?.email_error,
    }
  },

  toggleActive: async (id, isActive) => {
    const { error } = await supabase
      .from('perfiles')
      .update({ activo: isActive })
      .eq('id', id)

    if (error) throw error
    set((s) => ({
      employees: s.employees.map((e) => e.id === id ? { ...e, activo: isActive } : e),
    }))
  },

  updateDepartment: async (id, departmentId) => {
    const { error } = await supabase
      .from('perfiles')
      .update({ departamento_id: departmentId })
      .eq('id', id)

    if (error) throw error
    set((s) => ({
      employees: s.employees.map((e) => e.id === id ? { ...e, departamento_id: departmentId } : e),
    }))
  },
}))
