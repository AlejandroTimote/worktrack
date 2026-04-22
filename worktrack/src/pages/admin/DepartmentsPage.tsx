import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useDepartmentStore } from '../../stores/departmentStore'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'

const schema = z.object({
  nombre: z.string().min(2, 'Mínimo 2 caracteres').max(60, 'Máximo 60 caracteres'),
})
type DeptForm = z.infer<typeof schema>

export function DepartmentsPage() {
  const { departments, loading, fetchDepartments, createDepartment, updateDepartment, deleteDepartment } =
    useDepartmentStore()

  const [modalOpen, setModalOpen]   = useState(false)
  const [editTarget, setEditTarget] = useState<{ id: string; nombre: string } | null>(null)
  const [formError, setFormError]   = useState<string | null>(null)

  useEffect(() => { fetchDepartments() }, [])

  const { register, handleSubmit, reset, setValue, formState: { errors, isSubmitting } } =
    useForm<DeptForm>({ resolver: zodResolver(schema) })

  function openCreate() {
    setEditTarget(null)
    reset({ nombre: '' })
    setFormError(null)
    setModalOpen(true)
  }

  function openEdit(dept: { id: string; nombre: string }) {
    setEditTarget(dept)
    reset({ nombre: dept.nombre })
    setFormError(null)
    setModalOpen(true)
  }

  function closeModal() {
    setModalOpen(false)
    reset()
    setEditTarget(null)
    setFormError(null)
  }

  const onSubmit = async (data: DeptForm) => {
    setFormError(null)
    try {
      if (editTarget) {
        await updateDepartment(editTarget.id, data.nombre)
      } else {
        await createDepartment(data.nombre)
      }
      closeModal()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Error al guardar')
    }
  }

  const handleDelete = async (id: string, nombre: string) => {
    if (!confirm(`¿Eliminar el departamento "${nombre}"? Los empleados asignados quedarán sin departamento.`)) return
    try {
      await deleteDepartment(id)
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Error al eliminar')
    }
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Departamentos</h1>
          <p className="text-sm text-gray-500">{departments.length} departamento{departments.length !== 1 ? 's' : ''} en tu empresa</p>
        </div>
        <Button onClick={openCreate}>+ Nuevo departamento</Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : departments.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
          <p className="text-2xl mb-2">🏗️</p>
          <p className="text-gray-900 font-medium">Sin departamentos</p>
          <p className="text-sm text-gray-400 mt-1">
            Crea departamentos para organizar a tus empleados.
          </p>
          <Button className="mt-4" onClick={openCreate}>Crear primer departamento</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {departments.map((dept) => (
            <div
              key={dept.id}
              className="bg-white rounded-xl border border-gray-200 px-5 py-4 flex items-center justify-between hover:border-gray-300 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-primary-50 flex items-center justify-center text-primary-600 font-bold text-sm">
                  {dept.nombre.charAt(0).toUpperCase()}
                </div>
                <span className="font-medium text-gray-900">{dept.nombre}</span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => openEdit(dept)}
                  className="text-xs text-primary-600 hover:underline"
                >
                  Editar
                </button>
                <button
                  onClick={() => handleDelete(dept.id, dept.nombre)}
                  className="text-xs text-danger-600 hover:underline"
                >
                  Eliminar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editTarget ? 'Editar departamento' : 'Nuevo departamento'}
      >
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <Input
            label="Nombre del departamento"
            placeholder="Ventas, IT, Recursos Humanos…"
            error={errors.nombre?.message}
            {...register('nombre')}
          />

          {formError && (
            <p className="text-sm text-danger-600 bg-danger-50 rounded-lg px-3 py-2">{formError}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={closeModal}>Cancelar</Button>
            <Button type="submit" loading={isSubmitting}>
              {editTarget ? 'Guardar cambios' : 'Crear departamento'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
