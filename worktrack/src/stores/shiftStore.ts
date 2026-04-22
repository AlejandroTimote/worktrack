import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import type { Database } from '../types/supabase'

type Shift = Database['public']['Tables']['turnos']['Row']
type EmployeeShift = Database['public']['Tables']['turnos_empleados']['Row']

interface CreateShiftPayload {
  nombre: string
  hora_inicio: string
  hora_fin: string
  tolerancia_minutos: number
  dias_semana: number[]
  empresa_id: string
}

interface AssignShiftPayload {
  empleado_id: string
  turno_id: string
  vigente_desde: string
  vigente_hasta?: string | null
}

interface ShiftState {
  shifts: Shift[]
  employeeShifts: EmployeeShift[]
  loading: boolean
  error: string | null
  fetchShifts: () => Promise<void>
  fetchEmployeeShifts: (employeeId?: string) => Promise<void>
  createShift: (data: CreateShiftPayload) => Promise<void>
  updateShift: (id: string, data: Partial<CreateShiftPayload>) => Promise<void>
  deleteShift: (id: string) => Promise<void>
  assignShift: (data: AssignShiftPayload) => Promise<void>
  updateAssignment: (empleadoId: string, oldTurnoId: string, vigentDesde: string, data: AssignShiftPayload) => Promise<void>
  deleteAssignment: (empleadoId: string, turnoId: string, vigentDesde: string) => Promise<void>
  revokeShift: (employeeId: string, shiftId: string, vigentDesde: string) => Promise<void>
}

export const useShiftStore = create<ShiftState>((set, get) => ({
  shifts: [],
  employeeShifts: [],
  loading: false,
  error: null,

  fetchShifts: async () => {
    set({ loading: true, error: null })
    const { data, error } = await supabase
      .from('turnos')
      .select('*')
      .order('nombre')

    if (error) { set({ error: error.message, loading: false }); return }
    set({ shifts: data ?? [], loading: false })
  },

  fetchEmployeeShifts: async (employeeId) => {
    let query = supabase
      .from('turnos_empleados')
      .select('*')
      .order('vigente_desde', { ascending: false })

    if (employeeId) query = query.eq('empleado_id', employeeId)

    const { data, error } = await query
    if (error) { set({ error: error.message }); return }
    set({ employeeShifts: data ?? [] })
  },

  createShift: async (data) => {
    const { error } = await supabase.from('turnos').insert(data)
    if (error) throw error
    await get().fetchShifts()
  },

  updateShift: async (id, data) => {
    const { error } = await supabase.from('turnos').update(data).eq('id', id)
    if (error) throw error
    await get().fetchShifts()
  },

  deleteShift: async (id) => {
    const { error } = await supabase.from('turnos').delete().eq('id', id)
    if (error) throw error
    set((s) => ({ shifts: s.shifts.filter((sh) => sh.id !== id) }))
  },

  assignShift: async (data) => {
    const { error } = await supabase.from('turnos_empleados').insert(data)
    if (error) throw error
    await get().fetchEmployeeShifts()
  },

  updateAssignment: async (empleadoId, oldTurnoId, vigentDesde, data) => {
    // Borra la fila antigua y crea la nueva (la PK es empleado_id + turno_id + vigente_desde)
    const { error: delErr } = await supabase
      .from('turnos_empleados')
      .delete()
      .eq('empleado_id', empleadoId)
      .eq('turno_id', oldTurnoId)
      .eq('vigente_desde', vigentDesde)
    if (delErr) throw delErr

    const { error: insErr } = await supabase.from('turnos_empleados').insert(data)
    if (insErr) throw insErr

    await get().fetchEmployeeShifts()
  },

  deleteAssignment: async (empleadoId, turnoId, vigentDesde) => {
    const { error } = await supabase
      .from('turnos_empleados')
      .delete()
      .eq('empleado_id', empleadoId)
      .eq('turno_id', turnoId)
      .eq('vigente_desde', vigentDesde)
    if (error) throw error
    set((s) => ({
      employeeShifts: s.employeeShifts.filter(
        (es) => !(es.empleado_id === empleadoId && es.turno_id === turnoId && es.vigente_desde === vigentDesde)
      ),
    }))
  },

  revokeShift: async (employeeId, shiftId, vigentDesde) => {
    const today = new Date().toISOString().split('T')[0]
    const { error } = await supabase
      .from('turnos_empleados')
      .update({ vigente_hasta: today })
      .eq('empleado_id', employeeId)
      .eq('turno_id', shiftId)
      .eq('vigente_desde', vigentDesde)

    if (error) throw error
    await get().fetchEmployeeShifts()
  },
}))
