import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '../../lib/supabase'
import { useEmployeeStore } from '../../stores/employeeStore'
import { useAuthStore } from '../../stores/authStore'
import { Table, type Column } from '../../components/ui/Table'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { Badge } from '../../components/ui/Badge'
import type { Profile } from '../../types'

const createSchema = z.object({
  email:           z.string().email('Email inválido'),
  nombre_completo: z.string().min(2, 'Mínimo 2 caracteres'),
  rol:             z.enum(['empleado', 'supervisor']),
  departamento_id: z.string().optional(),
  telefono:        z.string().max(30).optional().or(z.literal('')),
})
type CreateForm = z.infer<typeof createSchema>

type AlertType = { type: 'success' | 'warning' | 'error'; message: string }

export function EmployeesPage() {
  const { user } = useAuthStore()
  const { employees, loading, fetchEmployees, createEmployee, toggleActive, resetPassword } = useEmployeeStore()
  const [departments, setDepartments] = useState<{ id: string; nombre: string }[]>([])
  const [modalOpen, setModalOpen]     = useState(false)
  const [formError, setFormError]     = useState<string | null>(null)
  const [alert, setAlert]             = useState<AlertType | null>(null)
  const [resettingId, setResettingId] = useState<string | null>(null)

  useEffect(() => {
    fetchEmployees()
    supabase.from('departamentos').select('id, nombre').then(({ data }) => setDepartments(data ?? []))
  }, [])

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } =
    useForm<CreateForm>({ resolver: zodResolver(createSchema) })

  const showAlert = (a: AlertType) => {
    setAlert(a)
    setTimeout(() => setAlert(null), 8000)
  }

  const onSubmit = async (data: CreateForm) => {
    setFormError(null)
    try {
      const result = await createEmployee({
        email:           data.email,
        nombre_completo: data.nombre_completo,
        rol:             data.rol,
        departamento_id: data.departamento_id || null,
        telefono:        data.telefono || null,
      })
      setModalOpen(false)
      reset()
      if (result.email_enviado) {
        showAlert({ type: 'success', message: `Empleado creado. Email enviado a ${data.email} con la contraseña temporal.` })
      } else {
        showAlert({ type: 'warning', message: `Empleado creado, pero el email NO se pudo enviar. ${result.email_error ?? ''} — Usa "Reiniciar clave" para reenviar.` })
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al crear el empleado')
    }
  }

  const handleResetPassword = async (emp: Profile) => {
    if (!confirm(`¿Reiniciar la contraseña de ${emp.nombre_completo}? Se generará una nueva clave temporal y se enviará a ${(emp as Profile & { email?: string }).email ?? 'su email'}.`)) return
    setResettingId(emp.id)
    try {
      const result = await resetPassword(emp.id)
      if (result.email_enviado) {
        showAlert({ type: 'success', message: `Contraseña reiniciada y email enviado a ${(emp as Profile & { email?: string }).email ?? emp.nombre_completo}.` })
      } else {
        showAlert({ type: 'warning', message: `Contraseña reiniciada, pero el email NO se pudo enviar. ${result.email_error ?? ''} — Verifica los secrets de Resend en Supabase.` })
      }
    } catch (err) {
      showAlert({ type: 'error', message: err instanceof Error ? err.message : 'Error al reiniciar la contraseña' })
    } finally {
      setResettingId(null)
    }
  }

  const closeModal = () => { setModalOpen(false); reset(); setFormError(null) }

  const columns: Column<Profile>[] = [
    {
      key: 'name',
      header: 'Nombre',
      render: (r) => (
        <div>
          <p className="font-medium text-gray-900">{r.nombre_completo}</p>
          <p className="text-xs text-gray-400">{(r as Profile & { email?: string }).email ?? ''}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Rol',
      render: (r) => (
        <Badge variant={r.rol === 'supervisor' ? 'info' : 'neutral'}>
          {r.rol === 'supervisor' ? 'Supervisor' : 'Empleado'}
        </Badge>
      ),
    },
    {
      key: 'department',
      header: 'Departamento',
      render: (r) => {
        const dept = departments.find((d) => d.id === r.departamento_id)
        return <span className="text-gray-500">{dept?.nombre ?? '—'}</span>
      },
    },
    {
      key: 'status',
      header: 'Estado',
      render: (r) => (
        <Badge variant={r.activo ? 'success' : 'neutral'}>
          {r.activo ? 'Activo' : 'Inactivo'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (r) => r.id === user?.id ? null : (
        <div className="flex items-center gap-3">
          <button
            onClick={(e) => { e.stopPropagation(); handleResetPassword(r) }}
            disabled={resettingId === r.id}
            className="text-xs font-medium text-primary-600 hover:underline disabled:opacity-50"
          >
            {resettingId === r.id ? 'Enviando…' : 'Reiniciar clave'}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); toggleActive(r.id, !r.activo) }}
            className={`text-xs font-medium ${r.activo ? 'text-danger-600 hover:underline' : 'text-success-600 hover:underline'}`}
          >
            {r.activo ? 'Desactivar' : 'Activar'}
          </button>
        </div>
      ),
    },
  ]

  const filtered = employees.filter((e) => e.rol !== 'admin')

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Empleados</h1>
          <p className="text-sm text-gray-500">{filtered.length} personas en tu empresa</p>
        </div>
        <Button onClick={() => setModalOpen(true)}>+ Crear empleado</Button>
      </div>

      {alert && (
        <div className={`mb-4 flex items-start justify-between p-3 rounded-lg text-sm border ${
          alert.type === 'success' ? 'bg-green-50 text-green-700 border-green-200' :
          alert.type === 'warning' ? 'bg-yellow-50 text-yellow-800 border-yellow-200' :
          'bg-red-50 text-red-700 border-red-200'
        }`}>
          <span>{alert.type === 'success' ? '✓ ' : alert.type === 'warning' ? '⚠ ' : '✕ '}{alert.message}</span>
          <button onClick={() => setAlert(null)} className="ml-3 font-bold opacity-60 hover:opacity-100 shrink-0">×</button>
        </div>
      )}

      <Table
        columns={columns}
        data={filtered}
        keyExtractor={(r) => r.id}
        loading={loading}
        emptyMessage="Aún no hay empleados. Crea el primero."
      />

      <Modal open={modalOpen} onClose={closeModal} title="Crear nuevo empleado">
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <Input
            label="Email"
            type="email"
            placeholder="empleado@empresa.com"
            error={errors.email?.message}
            {...register('email')}
          />
          <Input
            label="Nombre completo"
            placeholder="María García"
            error={errors.nombre_completo?.message}
            {...register('nombre_completo')}
          />
          <Select
            label="Rol"
            options={[
              { value: 'empleado',   label: 'Empleado'   },
              { value: 'supervisor', label: 'Supervisor' },
            ]}
            error={errors.rol?.message}
            {...register('rol')}
          />
          <Select
            label="Departamento (opcional)"
            placeholder="Sin departamento"
            options={departments.map((d) => ({ value: d.id, label: d.nombre }))}
            error={errors.departamento_id?.message}
            {...register('departamento_id')}
          />
          <Input
            label="Teléfono (opcional)"
            placeholder="+57 300 000 0000"
            {...register('telefono')}
          />

          <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-xs text-blue-700">
            Se generará una contraseña temporal y se enviará por email al empleado.
            Deberá cambiarla en su primer inicio de sesión.
          </div>

          {formError && (
            <p className="text-sm text-danger-600 bg-danger-50 rounded-lg px-3 py-2">{formError}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={closeModal}>Cancelar</Button>
            <Button type="submit" loading={isSubmitting}>Crear empleado</Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
