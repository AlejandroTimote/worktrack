import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '../../lib/supabase'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { formatDateTime } from '../../utils/formatters'
import { registrarAuditoria } from '../../lib/auditoria'

const createSchema = z.object({
  companyName:   z.string().min(2, 'Mínimo 2 caracteres').max(100),
  correo:        z.string().email('Email inválido').optional().or(z.literal('')),
  telefono:      z.string().max(30).optional(),
  adminName:     z.string().min(2, 'Mínimo 2 caracteres').max(100),
  adminEmail:    z.string().email('Email inválido'),
  adminPassword: z.string().min(8, 'Mínimo 8 caracteres'),
})
type CreateForm = z.infer<typeof createSchema>

const editSchema = z.object({
  nombre:           z.string().min(2, 'Mínimo 2 caracteres').max(100),
  plan_suscripcion: z.enum(['free', 'starter', 'pro', 'enterprise']),
  correo:           z.string().email('Email inválido').optional().or(z.literal('')),
  telefono:         z.string().max(30).optional(),
})
type EditForm = z.infer<typeof editSchema>

interface Empresa {
  id:               string
  nombre:           string
  plan_suscripcion: string
  creado_en:        string
  num_perfiles:     number
  correo:           string | null
  telefono:         string | null
}

type SortField = 'nombre' | 'creado_en'

const PLAN_STYLES: Record<string, string> = {
  free:       'bg-gray-100 text-gray-600',
  starter:    'bg-blue-100 text-blue-700',
  pro:        'bg-purple-100 text-purple-700',
  enterprise: 'bg-yellow-100 text-yellow-700',
}

export function CompaniesPage() {
  const [companies, setCompanies]       = useState<Empresa[]>([])
  const [loading, setLoading]           = useState(true)
  const [modalOpen, setModalOpen]       = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Empresa | null>(null)
  const [editTarget, setEditTarget]     = useState<Empresa | null>(null)
  const [detailTarget, setDetailTarget] = useState<Empresa | null>(null)
  const [deleting, setDeleting]         = useState(false)
  const [error, setError]               = useState<string | null>(null)
  const [deleteError, setDeleteError]   = useState<string | null>(null)
  const [editError, setEditError]       = useState<string | null>(null)
  const [success, setSuccess]           = useState<string | null>(null)

  const [search, setSearch]         = useState('')
  const [filterPlan, setFilterPlan] = useState('')
  const [sortField, setSortField]   = useState<SortField>('creado_en')

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } =
    useForm<CreateForm>({ resolver: zodResolver(createSchema) })

  const {
    register: registerEdit,
    handleSubmit: handleSubmitEdit,
    reset: resetEdit,
    formState: { errors: editErrors, isSubmitting: isEditSubmitting },
  } = useForm<EditForm>({ resolver: zodResolver(editSchema) })

  useEffect(() => { loadCompanies() }, [])

  async function loadCompanies() {
    setLoading(true)
    const [{ data: empresasData }, { data: statsData }] = await Promise.all([
      supabase.from('empresas').select('id, nombre, plan_suscripcion, creado_en, correo, telefono').order('creado_en', { ascending: false }),
      supabase.rpc('get_platform_stats'),
    ])
    const statsMap: Record<string, number> = {}
    for (const s of statsData ?? []) statsMap[s.empresa_id] = s.total_empleados
    const mapped: Empresa[] = (empresasData ?? []).map((e) => ({
      id:               e.id,
      nombre:           e.nombre,
      plan_suscripcion: e.plan_suscripcion,
      creado_en:        e.creado_en,
      num_perfiles:     statsMap[e.id] ?? 0,
      correo:           e.correo ?? null,
      telefono:         e.telefono ?? null,
    }))
    setCompanies(mapped)
    setLoading(false)
  }

  async function onCreate(data: CreateForm) {
    setError(null)
    try {
      const res = await supabase.functions.invoke('register-company', {
        body: { companyName: data.companyName, fullName: data.adminName, email: data.adminEmail, password: data.adminPassword },
      })
      if (res.error)       throw new Error(res.error.message)
      if (res.data?.error) throw new Error(res.data.error)

      // Actualizar correo/telefono si se proporcionaron
      if (data.correo || data.telefono) {
        const { data: nueva } = await supabase.from('empresas').select('id').eq('nombre', data.companyName).order('creado_en', { ascending: false }).limit(1).single()
        if (nueva) {
          await supabase.from('empresas').update({ correo: data.correo || null, telefono: data.telefono || null }).eq('id', nueva.id)
        }
      }

      await registrarAuditoria({
        accion:      'crear',
        entidad:     'empresa',
        descripcion: `Empresa '${data.companyName}' creada con admin ${data.adminEmail}`,
        datos_nuevos: { nombre: data.companyName, correo: data.correo, adminEmail: data.adminEmail, plan: 'free' },
      })
      setSuccess(`Empresa "${data.companyName}" creada. El admin recibirá un email de confirmación.`)
      setModalOpen(false)
      reset()
      loadCompanies()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear la empresa')
    }
  }

  function openEdit(c: Empresa) {
    setEditTarget(c)
    setEditError(null)
    resetEdit({
      nombre:           c.nombre,
      plan_suscripcion: c.plan_suscripcion as EditForm['plan_suscripcion'],
      correo:           c.correo ?? '',
      telefono:         c.telefono ?? '',
    })
  }

  async function onEdit(data: EditForm) {
    if (!editTarget) return
    setEditError(null)
    const { error: updateErr } = await supabase
      .from('empresas')
      .update({ nombre: data.nombre, plan_suscripcion: data.plan_suscripcion, correo: data.correo || null, telefono: data.telefono || null })
      .eq('id', editTarget.id)

    if (updateErr) { setEditError('Error al actualizar: ' + updateErr.message); return }

    await registrarAuditoria({
      accion:           'editar',
      entidad:          'empresa',
      registro_id:      editTarget.id,
      descripcion:      `Empresa '${editTarget.nombre}' actualizada`,
      datos_anteriores: { nombre: editTarget.nombre, plan_suscripcion: editTarget.plan_suscripcion, correo: editTarget.correo, telefono: editTarget.telefono },
      datos_nuevos:     { nombre: data.nombre, plan_suscripcion: data.plan_suscripcion, correo: data.correo, telefono: data.telefono },
    })
    setCompanies((prev) => prev.map((c) =>
      c.id === editTarget.id
        ? { ...c, nombre: data.nombre, plan_suscripcion: data.plan_suscripcion, correo: data.correo || null, telefono: data.telefono || null }
        : c
    ))
    setSuccess(`Empresa "${data.nombre}" actualizada.`)
    setEditTarget(null)
  }

  async function onDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    setDeleteError(null)
    const { error: deleteErr } = await supabase.from('empresas').delete().eq('id', deleteTarget.id)
    if (deleteErr) { setDeleteError('Error al eliminar: ' + deleteErr.message); setDeleting(false); return }
    await registrarAuditoria({
      accion:           'eliminar',
      entidad:          'empresa',
      registro_id:      deleteTarget.id,
      descripcion:      `Empresa '${deleteTarget.nombre}' eliminada`,
      datos_anteriores: { id: deleteTarget.id, nombre: deleteTarget.nombre, plan_suscripcion: deleteTarget.plan_suscripcion },
    })
    setSuccess(`Empresa "${deleteTarget.nombre}" eliminada correctamente.`)
    setDeleteTarget(null)
    setDeleting(false)
    loadCompanies()
  }

  const filtered = companies
    .filter((c) => {
      const matchesSearch = c.nombre.toLowerCase().includes(search.toLowerCase())
      const matchesPlan   = filterPlan ? c.plan_suscripcion === filterPlan : true
      return matchesSearch && matchesPlan
    })
    .sort((a, b) => {
      if (sortField === 'nombre') return a.nombre.localeCompare(b.nombre)
      return new Date(b.creado_en).getTime() - new Date(a.creado_en).getTime()
    })

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl p-6 mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <span>🏢</span> Gestión de Empresas
            </h1>
            <p className="text-sm text-gray-500 mt-1">{companies.length} empresas registradas en la plataforma</p>
          </div>
          <Button onClick={() => setModalOpen(true)}>+ Nueva empresa</Button>
        </div>
      </div>

      {success && (
        <div className="mb-4 flex items-center justify-between p-3 bg-green-50 text-green-700 rounded-lg text-sm border border-green-200">
          <span>{success}</span>
          <button className="ml-2 text-green-500 font-bold hover:opacity-70" onClick={() => setSuccess(null)}>×</button>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-wrap gap-3 mb-5">
        <input type="text" placeholder="Buscar por nombre..." value={search} onChange={(e) => setSearch(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 w-52" />
        <select value={filterPlan} onChange={(e) => setFilterPlan(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">Todos los planes</option>
          <option value="free">Free</option>
          <option value="starter">Starter</option>
          <option value="pro">Pro</option>
          <option value="enterprise">Enterprise</option>
        </select>
        <select value={sortField} onChange={(e) => setSortField(e.target.value as SortField)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="creado_en">Ordenar por fecha</option>
          <option value="nombre">Ordenar por nombre</option>
        </select>
        {(search || filterPlan) && (
          <button onClick={() => { setSearch(''); setFilterPlan('') }} className="text-sm text-gray-500 hover:text-gray-700 underline">Limpiar</button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                {['Empresa', 'Plan', 'Empleados', 'Contacto', 'Fecha de registro', 'Acciones'].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-blue-50/30 transition-colors">
                  <td className="px-4 py-3 font-medium text-gray-900">{c.nombre}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-semibold ${PLAN_STYLES[c.plan_suscripcion] ?? 'bg-gray-100 text-gray-600'}`}>
                      {c.plan_suscripcion.charAt(0).toUpperCase() + c.plan_suscripcion.slice(1)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600 text-sm">{c.num_perfiles}</td>
                  <td className="px-4 py-3 text-xs text-gray-400">
                    {c.correo && <p>{c.correo}</p>}
                    {c.telefono && <p>{c.telefono}</p>}
                    {!c.correo && !c.telefono && <span>—</span>}
                  </td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{formatDateTime(c.creado_en)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <button onClick={() => setDetailTarget(c)} title="Ver información completa"
                        className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors">
                        👁️
                      </button>
                      <button onClick={() => openEdit(c)} title="Editar empresa"
                        className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-50 hover:text-blue-700 transition-colors">
                        ✏️
                      </button>
                      <button onClick={() => { setDeleteTarget(c); setDeleteError(null) }} title="Eliminar empresa"
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 hover:text-red-700 transition-colors">
                        🗑️
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <p className="text-center text-gray-400 py-12">
              {search || filterPlan ? 'Sin empresas con esos filtros.' : 'Sin empresas registradas aún.'}
            </p>
          )}
        </div>
      )}

      {/* Modal: crear empresa */}
      <Modal open={modalOpen} onClose={() => { setModalOpen(false); reset(); setError(null) }} title="Crear nueva empresa">
        <form onSubmit={handleSubmit(onCreate)} className="flex flex-col gap-4">
          <Input label="Nombre de la empresa" placeholder="Acme S.A." error={errors.companyName?.message} {...register('companyName')} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Email de contacto" type="email" placeholder="info@empresa.com" error={errors.correo?.message} {...register('correo')} />
            <Input label="Teléfono" placeholder="+34 900 000 000" error={errors.telefono?.message} {...register('telefono')} />
          </div>

          <hr className="border-gray-100" />
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Administrador de la empresa</p>
          <Input label="Nombre completo" placeholder="Juan García" error={errors.adminName?.message} {...register('adminName')} />
          <Input label="Email del administrador" type="email" placeholder="admin@empresa.com" error={errors.adminEmail?.message} {...register('adminEmail')} />
          <Input label="Contraseña inicial" type="password" placeholder="Mínimo 8 caracteres" error={errors.adminPassword?.message} {...register('adminPassword')} />

          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{error}</p>}
          <p className="text-xs text-gray-400">La empresa se crea con plan Free. El admin recibirá un email para confirmar su cuenta.</p>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={() => { setModalOpen(false); reset(); setError(null) }}>Cancelar</Button>
            <Button type="submit" loading={isSubmitting}>Crear empresa</Button>
          </div>
        </form>
      </Modal>

      {/* Modal: editar empresa */}
      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title="Editar empresa" size="sm">
        {editTarget && (
          <form onSubmit={handleSubmitEdit(onEdit)} className="flex flex-col gap-4">
            <Input label="Nombre de la empresa" error={editErrors.nombre?.message} {...registerEdit('nombre')} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Email de contacto" type="email" error={editErrors.correo?.message} {...registerEdit('correo')} />
              <Input label="Teléfono" error={editErrors.telefono?.message} {...registerEdit('telefono')} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Plan de suscripción</label>
              <select className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                {...registerEdit('plan_suscripcion')}>
                <option value="free">Free</option>
                <option value="starter">Starter</option>
                <option value="pro">Pro</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </div>
            {editError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{editError}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" type="button" onClick={() => setEditTarget(null)}>Cancelar</Button>
              <Button type="submit" loading={isEditSubmitting}>Guardar cambios</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: ver detalle */}
      <Modal open={!!detailTarget} onClose={() => setDetailTarget(null)} title="Información de la empresa">
        {detailTarget && (
          <div className="flex flex-col gap-5">
            {/* Cabecera */}
            <div className="flex items-center gap-4 p-4 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-100">
              <div className="w-14 h-14 rounded-full bg-blue-200 flex items-center justify-center text-2xl font-bold text-blue-700 shrink-0">
                {detailTarget.nombre.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold text-gray-900 truncate">{detailTarget.nombre}</p>
                <p className="text-sm text-gray-500 truncate">{detailTarget.correo ?? 'Sin correo registrado'}</p>
                <span className={`mt-1 inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${PLAN_STYLES[detailTarget.plan_suscripcion] ?? 'bg-gray-100 text-gray-600'}`}>
                  {detailTarget.plan_suscripcion.charAt(0).toUpperCase() + detailTarget.plan_suscripcion.slice(1)}
                </span>
              </div>
            </div>

            {/* Contacto */}
            <section>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Contacto</p>
              <div className="grid grid-cols-2 gap-3">
                <EmpresaDetailCard icon="📧" label="Correo electrónico" value={detailTarget.correo ?? '—'} />
                <EmpresaDetailCard icon="📞" label="Teléfono" value={detailTarget.telefono ?? '—'} />
              </div>
            </section>

            {/* Suscripción y uso */}
            <section>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Suscripción y uso</p>
              <div className="grid grid-cols-2 gap-3">
                <EmpresaDetailCard icon="💳" label="Plan activo" value={detailTarget.plan_suscripcion.charAt(0).toUpperCase() + detailTarget.plan_suscripcion.slice(1)} />
                <EmpresaDetailCard icon="👥" label="Usuarios registrados" value={`${detailTarget.num_perfiles} empleado${detailTarget.num_perfiles !== 1 ? 's' : ''}`} />
              </div>
            </section>

            {/* Cuenta */}
            <section>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Cuenta</p>
              <div className="grid grid-cols-1 gap-3">
                <EmpresaDetailCard icon="📅" label="Fecha de registro en la plataforma" value={formatDateTime(detailTarget.creado_en)} />
              </div>
            </section>

            <div className="flex justify-end pt-1">
              <Button variant="secondary" onClick={() => setDetailTarget(null)}>Cerrar</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: confirmar eliminación */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Eliminar empresa" size="sm">
        {deleteTarget && (
          <div className="flex flex-col gap-4">
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-sm text-red-800">¿Estás seguro de que quieres eliminar la empresa <strong>"{deleteTarget.nombre}"</strong>?</p>
              <p className="text-xs text-red-600 mt-2">Esta acción no se puede deshacer. Se eliminarán todos los datos asociados.</p>
            </div>
            {deleteError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{deleteError}</p>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Cancelar</Button>
              <Button variant="danger" loading={deleting} onClick={onDelete}>Sí, eliminar empresa</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function EmpresaDetailCard({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 border border-gray-100">
      <span className="text-lg shrink-0 mt-0.5">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-gray-400 font-medium">{label}</p>
        <p className="text-sm font-semibold text-gray-800 truncate">{value}</p>
      </div>
    </div>
  )
}
