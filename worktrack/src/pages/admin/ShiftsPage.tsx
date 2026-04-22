import React, { useEffect, useState } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useShiftStore } from '../../stores/shiftStore'
import { useEmployeeStore } from '../../stores/employeeStore'
import { useAuthStore } from '../../stores/authStore'
import { Table, type Column } from '../../components/ui/Table'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { formatDaysOfWeek } from '../../utils/formatters'
import type { Database } from '../../types/supabase'

type Turno = Database['public']['Tables']['turnos']['Row']
type EmployeeShift = Database['public']['Tables']['turnos_empleados']['Row']

const DAYS = [
  { value: 1, label: 'Lun' }, { value: 2, label: 'Mar' }, { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' }, { value: 5, label: 'Vie' }, { value: 6, label: 'Sáb' },
  { value: 0, label: 'Dom' },
]

// ── Schema horario ──────────────────────────────────────────────────
const shiftSchema = z.object({
  nombre: z.string().min(2, 'Mínimo 2 caracteres'),
  hora_inicio: z.string().regex(/^\d{2}:\d{2}$/, 'Formato HH:MM'),
  hora_fin: z.string().regex(/^\d{2}:\d{2}$/, 'Formato HH:MM'),
  tolerancia_minutos: z.coerce.number().int().min(0).max(120),
  dias_semana: z.array(z.number()).min(1, 'Selecciona al menos un día'),
})
type ShiftForm = z.infer<typeof shiftSchema>

// ── Tipo asignación ─────────────────────────────────────────────────
interface AssignForm {
  empleado_id:   string
  turno_id:      string
  vigente_desde: string
  vigente_hasta: string
}

// Formulario de asignación — completamente controlado con useState.
// Evita todos los problemas de sincronización de react-hook-form con <select>.
function AssignShiftForm({
  defaultValues,
  isEdit,
  shifts,
  employees,
  employeeShifts,
  editAssignment,
  onSuccess,
  onClose,
}: {
  defaultValues: AssignForm
  isEdit: boolean
  shifts: Turno[]
  employees: { id: string; nombre_completo: string }[]
  employeeShifts: EmployeeShift[]
  editAssignment: EmployeeShift | null
  onSuccess: (payload: { empleado_id: string; turno_id: string; vigente_desde: string; vigente_hasta: string | null }, isEdit: boolean, original: EmployeeShift | null) => Promise<void>
  onClose: () => void
}) {
  const [empleadoId,   setEmpleadoId]   = useState(defaultValues.empleado_id)
  const [turnoId,      setTurnoId]      = useState(defaultValues.turno_id)
  const [desde,        setDesde]        = useState(defaultValues.vigente_desde)
  const [hasta,        setHasta]        = useState(defaultValues.vigente_hasta ?? '')
  const [submitting,   setSubmitting]   = useState(false)
  const [formError,    setFormError]    = useState<string | null>(null)
  const [fieldErrors,  setFieldErrors]  = useState<{ empleado?: string; turno?: string; desde?: string }>({})

  const validate = () => {
    const e: typeof fieldErrors = {}
    if (!empleadoId) e.empleado = 'Selecciona un empleado'
    if (!turnoId)    e.turno    = 'Selecciona un horario'
    if (!desde)      e.desde    = 'Requerido'
    return e
  }

  const onSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const errs = validate()
    setFieldErrors(errs)
    if (Object.keys(errs).length > 0) return

    setFormError(null)
    if (isEdit && editAssignment) {
      const others = employeeShifts.filter(
        (es) => es.empleado_id === empleadoId &&
          !(es.turno_id === editAssignment.turno_id && es.vigente_desde === editAssignment.vigente_desde)
      )
      if (others.length >= 2) { setFormError('Un empleado no puede tener más de 2 horarios'); return }
    } else {
      const existing = employeeShifts.filter((es) => es.empleado_id === empleadoId)
      if (existing.length >= 2) { setFormError('Un empleado no puede tener más de 2 horarios'); return }
    }

    setSubmitting(true)
    try {
      await onSuccess(
        { empleado_id: empleadoId, turno_id: turnoId, vigente_desde: desde, vigente_hasta: hasta || null },
        isEdit,
        editAssignment,
      )
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Error al guardar')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Select
        label="Empleado"
        placeholder="Selecciona un empleado"
        options={employees.map((e) => ({ value: e.id, label: e.nombre_completo }))}
        error={fieldErrors.empleado}
        value={empleadoId}
        onChange={(e) => { setEmpleadoId((e.target as HTMLSelectElement).value); setFieldErrors((prev) => ({ ...prev, empleado: undefined })) }}
      />
      <Select
        label="Horario"
        placeholder="Selecciona un horario"
        options={shifts.map((s) => ({ value: s.id, label: `${s.nombre} (${s.hora_inicio.slice(0,5)}–${s.hora_fin.slice(0,5)})` }))}
        error={fieldErrors.turno}
        value={turnoId}
        onChange={(e) => { setTurnoId((e.target as HTMLSelectElement).value); setFieldErrors((prev) => ({ ...prev, turno: undefined })) }}
      />
      <div className="grid grid-cols-2 gap-4">
        <Input
          label="Fecha inicio"
          type="date"
          value={desde}
          error={fieldErrors.desde}
          onChange={(e) => { setDesde(e.target.value); setFieldErrors((prev) => ({ ...prev, desde: undefined })) }}
        />
        <Input
          label="Fecha fin (opcional)"
          type="date"
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
        />
      </div>

      {formError && <p className="text-sm text-danger-600 bg-danger-50 rounded-lg px-3 py-2">{formError}</p>}

      <div className="flex justify-end gap-3 pt-2">
        <Button variant="secondary" type="button" onClick={onClose}>Cancelar</Button>
        <Button type="submit" loading={submitting}>{isEdit ? 'Guardar cambios' : 'Asignar'}</Button>
      </div>
    </form>
  )
}

// ── Página principal ────────────────────────────────────────────────
export function ShiftsPage() {
  const { user } = useAuthStore()
  const {
    shifts, loading, fetchShifts, createShift, updateShift, deleteShift,
    assignShift, updateAssignment, fetchEmployeeShifts, employeeShifts, deleteAssignment,
  } = useShiftStore()
  const { employees, fetchEmployees } = useEmployeeStore()

  const [tab, setTab]               = useState<'shifts' | 'assignments'>('shifts')
  const [shiftModal, setShiftModal] = useState(false)
  const [editTarget, setEditTarget] = useState<Turno | null>(null)
  const [shiftError, setShiftError] = useState<string | null>(null)

  // Estado del modal de asignación — null = cerrado
  const [assignState, setAssignState] = useState<{
    open: boolean
    editRow: EmployeeShift | null
    defaults: AssignForm
  }>({ open: false, editRow: null, defaults: { empleado_id: '', turno_id: '', vigente_desde: '', vigente_hasta: '' } })

  useEffect(() => {
    fetchShifts()
    fetchEmployees()
    fetchEmployeeShifts()
  }, [])

  // ── Formulario horario ──────────────────────────────────────────
  const {
    register: regShift, handleSubmit: handleShift, reset: resetShift,
    control: shiftCtrl, formState: { errors: shiftErr, isSubmitting: shiftSubmitting },
  } = useForm<ShiftForm>({
    resolver: zodResolver(shiftSchema),
    defaultValues: { dias_semana: [1, 2, 3, 4, 5], tolerancia_minutos: 10 },
  })

  function openCreate() {
    setEditTarget(null)
    resetShift({ dias_semana: [1, 2, 3, 4, 5], tolerancia_minutos: 10 })
    setShiftError(null)
    setShiftModal(true)
  }

  function openEdit(shift: Turno) {
    setEditTarget(shift)
    resetShift({
      nombre: shift.nombre,
      hora_inicio: shift.hora_inicio.slice(0, 5),
      hora_fin: shift.hora_fin.slice(0, 5),
      tolerancia_minutos: shift.tolerancia_minutos,
      dias_semana: shift.dias_semana as number[],
    })
    setShiftError(null)
    setShiftModal(true)
  }

  function closeShiftModal() { setShiftModal(false); resetShift(); setEditTarget(null); setShiftError(null) }

  const onSaveShift = async (data: ShiftForm) => {
    setShiftError(null)
    try {
      editTarget
        ? await updateShift(editTarget.id, data)
        : await createShift({ ...data, empresa_id: user!.profile.empresa_id })
      closeShiftModal()
    } catch (e) {
      setShiftError(e instanceof Error ? e.message : 'Error al guardar el horario')
    }
  }

  // ── Handlers asignación ─────────────────────────────────────────
  function openNewAssign() {
    setAssignState({
      open: true,
      editRow: null,
      defaults: { empleado_id: '', turno_id: '', vigente_desde: '', vigente_hasta: '' },
    })
  }

  function openEditAssign(row: EmployeeShift) {
    setAssignState({
      open: true,
      editRow: row,
      defaults: {
        empleado_id:   row.empleado_id,
        turno_id:      row.turno_id,
        vigente_desde: row.vigente_desde,
        vigente_hasta: row.vigente_hasta ?? '',
      },
    })
  }

  function closeAssignModal() {
    setAssignState((s) => ({ ...s, open: false }))
  }

  const handleAssignSuccess = async (
    payload: { empleado_id: string; turno_id: string; vigente_desde: string; vigente_hasta: string | null },
    isEdit: boolean,
    original: EmployeeShift | null,
  ) => {
    if (isEdit && original) {
      await updateAssignment(original.empleado_id, original.turno_id, original.vigente_desde, payload)
    } else {
      await assignShift(payload)
    }
    closeAssignModal()
  }

  // ── Columnas ────────────────────────────────────────────────────
  const shiftCols: Column<Turno>[] = [
    { key: 'nombre',    header: 'Nombre',     render: (r) => <span className="font-medium">{r.nombre}</span> },
    { key: 'hours',     header: 'Horario',    render: (r) => `${r.hora_inicio.slice(0,5)} – ${r.hora_fin.slice(0,5)}` },
    { key: 'tolerance', header: 'Tolerancia', render: (r) => `${r.tolerancia_minutos} min` },
    { key: 'days',      header: 'Días',       render: (r) => formatDaysOfWeek(r.dias_semana) },
    {
      key: 'actions', header: '',
      render: (r) => (
        <div className="flex gap-3">
          <button onClick={() => openEdit(r)} className="text-xs text-primary-600 hover:underline">Editar</button>
          <button
            onClick={async () => {
              if (!confirm(`¿Eliminar el horario "${r.nombre}"?`)) return
              try { await deleteShift(r.id) } catch (e) { alert(e instanceof Error ? e.message : 'Error') }
            }}
            className="text-xs text-danger-600 hover:underline"
          >Eliminar</button>
        </div>
      ),
    },
  ]

  const assignmentCols: Column<EmployeeShift>[] = [
    {
      key: 'employee', header: 'Empleado',
      render: (r) => {
        const emp = employees.find((e) => e.id === r.empleado_id)
        return <span className="font-medium">{emp?.nombre_completo ?? r.empleado_id}</span>
      },
    },
    {
      key: 'shift', header: 'Horario',
      render: (r) => {
        const sh = shifts.find((s) => s.id === r.turno_id)
        return sh
          ? <span className="text-primary-700">{sh.nombre} ({sh.hora_inicio.slice(0,5)}–{sh.hora_fin.slice(0,5)})</span>
          : <span className="text-gray-400">—</span>
      },
    },
    { key: 'from', header: 'Desde', render: (r) => r.vigente_desde },
    {
      key: 'to', header: 'Hasta',
      render: (r) => r.vigente_hasta ?? <span className="text-gray-400">Indefinido</span>,
    },
    {
      key: 'actions', header: '',
      render: (r) => (
        <div className="flex gap-3">
          <button onClick={() => openEditAssign(r)} className="text-xs text-primary-600 hover:underline">Editar</button>
          <button
            onClick={async () => {
              const emp = employees.find((e) => e.id === r.empleado_id)
              const sh  = shifts.find((s) => s.id === r.turno_id)
              if (!confirm(`¿Eliminar la asignación de "${sh?.nombre ?? 'este horario'}" a ${emp?.nombre_completo ?? 'este empleado'}?`)) return
              try { await deleteAssignment(r.empleado_id, r.turno_id, r.vigente_desde) }
              catch (e) { alert(e instanceof Error ? e.message : 'Error') }
            }}
            className="text-xs text-danger-600 hover:underline"
          >Eliminar</button>
        </div>
      ),
    },
  ]

  const nonAdminEmployees = employees.filter((e) => e.rol !== 'admin')

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold text-gray-900">Horarios de trabajo</h1>
        <div className="flex gap-2">
          {tab === 'shifts'      && <Button onClick={openCreate}>+ Crear horario</Button>}
          {tab === 'assignments' && <Button onClick={openNewAssign}>+ Asignar horario</Button>}
        </div>
      </div>

      <div className="flex gap-1 bg-gray-100 rounded-lg p-1 mb-6 w-fit">
        {(['shifts', 'assignments'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
              tab === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {t === 'shifts' ? 'Horarios' : 'Asignaciones'}
          </button>
        ))}
      </div>

      {tab === 'shifts' && (
        <Table columns={shiftCols} data={shifts} keyExtractor={(r) => r.id} loading={loading}
          emptyMessage="No hay horarios. Crea el primero." />
      )}
      {tab === 'assignments' && (
        <Table columns={assignmentCols} data={employeeShifts}
          keyExtractor={(r) => `${r.empleado_id}-${r.turno_id}-${r.vigente_desde}`}
          loading={loading} emptyMessage="No hay asignaciones." />
      )}

      {/* Modal crear / editar horario */}
      <Modal open={shiftModal} onClose={closeShiftModal}
        title={editTarget ? 'Editar horario' : 'Crear nuevo horario'}>
        <form onSubmit={handleShift(onSaveShift)} className="flex flex-col gap-4">
          <Input label="Nombre del horario" placeholder="Jornada completa"
            error={shiftErr.nombre?.message} {...regShift('nombre')} />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Hora de entrada" type="time" error={shiftErr.hora_inicio?.message} {...regShift('hora_inicio')} />
            <Input label="Hora de salida"  type="time" error={shiftErr.hora_fin?.message}    {...regShift('hora_fin')} />
          </div>
          <Input label="Tolerancia (minutos)" type="number" min={0} max={120}
            error={shiftErr.tolerancia_minutos?.message} {...regShift('tolerancia_minutos')} />

          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">Días laborables</p>
            <Controller control={shiftCtrl} name="dias_semana" render={({ field }) => (
              <div className="flex flex-wrap gap-2">
                {DAYS.map((d) => {
                  const selected = field.value.includes(d.value)
                  return (
                    <button key={d.value} type="button"
                      onClick={() => field.onChange(selected ? field.value.filter((v) => v !== d.value) : [...field.value, d.value])}
                      className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${
                        selected ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-600 border-gray-300 hover:border-primary-400'
                      }`}
                    >{d.label}</button>
                  )
                })}
              </div>
            )} />
            {shiftErr.dias_semana && <p className="text-xs text-danger-600 mt-1">{shiftErr.dias_semana.message}</p>}
          </div>

          {shiftError && <p className="text-sm text-danger-600 bg-danger-50 rounded-lg px-3 py-2">{shiftError}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={closeShiftModal}>Cancelar</Button>
            <Button type="submit" loading={shiftSubmitting}>{editTarget ? 'Guardar cambios' : 'Crear horario'}</Button>
          </div>
        </form>
      </Modal>

      {/* Modal asignar / editar asignación
          AssignShiftForm solo se monta cuando open=true → defaultValues se aplican correctamente */}
      <Modal
        open={assignState.open}
        onClose={closeAssignModal}
        title={assignState.editRow ? 'Editar asignación' : 'Asignar horario a empleado'}
      >
        {assignState.open && (
          <AssignShiftForm
            key={assignState.editRow ? `${assignState.editRow.turno_id}-${assignState.editRow.vigente_desde}` : 'new'}
            defaultValues={assignState.defaults}
            isEdit={!!assignState.editRow}
            shifts={shifts}
            employees={nonAdminEmployees}
            employeeShifts={employeeShifts}
            editAssignment={assignState.editRow}
            onSuccess={handleAssignSuccess}
            onClose={closeAssignModal}
          />
        )}
      </Modal>
    </div>
  )
}
