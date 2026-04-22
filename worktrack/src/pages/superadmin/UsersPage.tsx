import { useEffect, useState } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../stores/authStore'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { PasswordInput } from '../../components/ui/PasswordInput'
import { Modal } from '../../components/ui/Modal'
import { formatDateTime } from '../../utils/formatters'
import { registrarAuditoria } from '../../lib/auditoria'

interface UserRow {
  id:                 string
  nombre_completo:    string
  rol:                string
  es_super_admin:     boolean
  activo:             boolean
  creado_en:          string
  empresa_id:         string
  telefono:           string | null
  email:              string | null
  debe_cambiar_clave: boolean
}

const ROLE_LABEL: Record<string, string> = {
  admin:      'Admin',
  supervisor: 'Supervisor',
  empleado:   'Empleado',
}

type FilterRol    = '' | 'admin' | 'supervisor' | 'empleado'
type FilterActivo = '' | 'activo' | 'inactivo'
type FilterSA     = '' | 'si' | 'no'

const createSchema = z.object({
  email:           z.string().email('Email inválido'),
  password:        z.string().min(8, 'Mínimo 8 caracteres'),
  nombre_completo: z.string().min(2, 'Mínimo 2 caracteres').max(100),
  rol:             z.enum(['admin', 'supervisor', 'empleado']),
  empresa_id:      z.string().min(1, 'Selecciona una empresa'),
  telefono:        z.string().max(30).optional(),
})
type CreateForm = z.infer<typeof createSchema>

const editSchema = z.object({
  nombre_completo: z.string().min(2, 'Mínimo 2 caracteres').max(100),
  rol:             z.enum(['admin', 'supervisor', 'empleado']),
  telefono:        z.string().max(30).optional(),
})
type EditForm = z.infer<typeof editSchema>

const resetSchema = z.object({
  nueva_clave:    z.string().min(8, 'Mínimo 8 caracteres').max(72),
  confirmar_clave: z.string().min(8),
}).refine((d) => d.nueva_clave === d.confirmar_clave, {
  message: 'Las contraseñas no coinciden',
  path: ['confirmar_clave'],
})
type ResetForm = z.infer<typeof resetSchema>

export function UsersPage() {
  const { user: me, session } = useAuthStore()
  const [users, setUsers]               = useState<UserRow[]>([])
  const [companies, setCompanies]       = useState<Record<string, string>>({})
  const [loading, setLoading]           = useState(true)
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null)
  const [editTarget, setEditTarget]     = useState<UserRow | null>(null)
  const [detailTarget, setDetailTarget] = useState<UserRow | null>(null)
  const [resetTarget, setResetTarget]   = useState<UserRow | null>(null)
  const [createOpen, setCreateOpen]     = useState(false)
  const [deleting, setDeleting]         = useState(false)
  const [deleteError, setDeleteError]   = useState<string | null>(null)
  const [editError, setEditError]       = useState<string | null>(null)
  const [createError, setCreateError]   = useState<string | null>(null)
  const [resetError, setResetError]     = useState<string | null>(null)
  const [success, setSuccess]           = useState<string | null>(null)

  // Filtros
  const [search, setSearch]               = useState('')
  const [filterEmpresa, setFilterEmpresa] = useState('')
  const [filterRol, setFilterRol]         = useState<FilterRol>('')
  const [filterActivo, setFilterActivo]   = useState<FilterActivo>('')
  const [filterSA, setFilterSA]           = useState<FilterSA>('')

  const {
    register: regCreate,
    handleSubmit: handleCreate,
    reset: resetCreate,
    setValue: setCreateValue,
    control: createControl,
    formState: { errors: createErrors, isSubmitting: isCreating },
  } = useForm<CreateForm>({ resolver: zodResolver(createSchema) })

  const {
    register: regEdit,
    handleSubmit: handleEdit,
    reset: resetEdit,
    formState: { errors: editErrors, isSubmitting: isEditing },
  } = useForm<EditForm>({ resolver: zodResolver(editSchema) })

  const {
    register: regReset,
    handleSubmit: handleResetSubmit,
    reset: resetResetForm,
    formState: { errors: resetErrors, isSubmitting: isResetting },
  } = useForm<ResetForm>({ resolver: zodResolver(resetSchema) })

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const [profilesRes, { data: comps }] = await Promise.all([
      supabase
        .from('perfiles')
        .select('id, nombre_completo, rol, es_super_admin, activo, creado_en, empresa_id, telefono, email, debe_cambiar_clave')
        .order('creado_en', { ascending: false }),
      supabase.from('empresas').select('id, nombre'),
    ])

    // Si falla por columnas faltantes (migración pendiente), reintenta sin ellas
    const profiles = profilesRes.error
      ? (await supabase
          .from('perfiles')
          .select('id, nombre_completo, rol, es_super_admin, activo, creado_en, empresa_id, telefono')
          .order('creado_en', { ascending: false })
        ).data
      : profilesRes.data

    const compMap: Record<string, string> = {}
    for (const c of comps ?? []) compMap[c.id] = c.nombre
    setCompanies(compMap)
    setUsers((profiles ?? []) as UserRow[])
    setLoading(false)
  }

  async function onCreate(data: CreateForm) {
    console.log('[Crear usuario] datos del form:', data)
    setCreateError(null)
    if (!session?.access_token) {
      setCreateError('Sesión no válida. Recarga la página.')
      return
    }
    const res = await supabase.functions.invoke('create-user', {
      body: {
        email:           data.email,
        password:        data.password,
        nombre_completo: data.nombre_completo,
        rol:             data.rol,
        empresa_id:      data.empresa_id,
        telefono:        data.telefono || null,
      },
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
    if (res.error) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = (res.error as any)?.context
      let serverMsg = res.error.message
      if (ctx && typeof ctx.json === 'function') {
        const body = await ctx.json().catch(() => null)
        console.error('[Crear usuario] HTTP', ctx.status, body)
        serverMsg = body?.error ?? body?.message ?? serverMsg
      } else {
        console.error('[Crear usuario] error de red/CORS:', res.error.message)
      }
      setCreateError(serverMsg)
      return
    }
    if (res.data?.error) {
      setCreateError(res.data.error)
      return
    }
    await registrarAuditoria({
      accion:      'crear',
      entidad:     'usuario',
      descripcion: `Usuario '${data.nombre_completo}' (${data.email}) creado con rol ${data.rol}`,
      datos_nuevos: { email: data.email, nombre_completo: data.nombre_completo, rol: data.rol, empresa_id: data.empresa_id },
    })
    setSuccess(`Usuario "${data.nombre_completo}" creado correctamente.`)
    setCreateOpen(false)
    resetCreate()
    load()
  }

  function openEdit(u: UserRow) {
    setEditTarget(u)
    setEditError(null)
    resetEdit({ nombre_completo: u.nombre_completo, rol: u.rol as EditForm['rol'], telefono: u.telefono ?? '' })
  }

  async function onEdit(data: EditForm) {
    if (!editTarget) return
    setEditError(null)
    const { error: updateErr } = await supabase
      .from('perfiles')
      .update({ nombre_completo: data.nombre_completo, rol: data.rol, telefono: data.telefono || null })
      .eq('id', editTarget.id)

    if (updateErr) { setEditError('Error al actualizar: ' + updateErr.message); return }

    await registrarAuditoria({
      accion:           'editar',
      entidad:          'usuario',
      registro_id:      editTarget.id,
      descripcion:      `Perfil de '${editTarget.nombre_completo}' actualizado`,
      datos_anteriores: { nombre_completo: editTarget.nombre_completo, rol: editTarget.rol, telefono: editTarget.telefono },
      datos_nuevos:     { nombre_completo: data.nombre_completo, rol: data.rol, telefono: data.telefono },
    })
    setUsers((prev) => prev.map((u) =>
      u.id === editTarget.id ? { ...u, nombre_completo: data.nombre_completo, rol: data.rol, telefono: data.telefono || null } : u
    ))
    setSuccess(`Perfil de "${data.nombre_completo}" actualizado.`)
    setEditTarget(null)
  }

  async function onResetPassword(data: ResetForm) {
    if (!resetTarget) return
    setResetError(null)
    if (!session?.access_token) {
      setResetError('Sesión no válida. Recarga la página.')
      return
    }
    const res = await supabase.functions.invoke('reset-user-password', {
      body: { user_id: resetTarget.id, new_password: data.nueva_clave },
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
    if (res.error || res.data?.error) {
      setResetError(res.data?.error ?? res.error?.message ?? 'Error al resetear la contraseña')
      return
    }
    setSuccess(`Contraseña de "${resetTarget.nombre_completo}" reseteada. Deberá cambiarla al iniciar sesión.`)
    setResetTarget(null)
    resetResetForm()
  }

  async function toggleSuperAdmin(userId: string, current: boolean) {
    if (userId === me?.id) return
    const target = users.find((u) => u.id === userId)
    const { error } = await supabase.from('perfiles').update({ es_super_admin: !current }).eq('id', userId)
    if (!error) {
      setUsers((prev) => prev.map((u) => u.id === userId ? { ...u, es_super_admin: !current } : u))
      await registrarAuditoria({
        accion:           'toggle_superadmin',
        entidad:          'usuario',
        registro_id:      userId,
        descripcion:      `Super admin ${!current ? 'concedido' : 'revocado'} a '${target?.nombre_completo ?? userId}'`,
        datos_anteriores: { es_super_admin: current },
        datos_nuevos:     { es_super_admin: !current },
      })
    }
  }

  async function toggleActive(userId: string, current: boolean) {
    const target = users.find((u) => u.id === userId)
    const { error } = await supabase.from('perfiles').update({ activo: !current }).eq('id', userId)
    if (!error) {
      setUsers((prev) => prev.map((u) => u.id === userId ? { ...u, activo: !current } : u))
      await registrarAuditoria({
        accion:           'toggle_activo',
        entidad:          'usuario',
        registro_id:      userId,
        descripcion:      `Usuario '${target?.nombre_completo ?? userId}' ${!current ? 'activado' : 'desactivado'}`,
        datos_anteriores: { activo: current },
        datos_nuevos:     { activo: !current },
      })
    }
  }

  async function onDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    setDeleteError(null)
    const { error: deleteErr } = await supabase.from('perfiles').delete().eq('id', deleteTarget.id)
    if (deleteErr) { setDeleteError('Error al eliminar: ' + deleteErr.message); setDeleting(false); return }
    await registrarAuditoria({
      accion:           'eliminar',
      entidad:          'usuario',
      registro_id:      deleteTarget.id,
      descripcion:      `Perfil de '${deleteTarget.nombre_completo}' eliminado`,
      datos_anteriores: { id: deleteTarget.id, nombre_completo: deleteTarget.nombre_completo, rol: deleteTarget.rol, empresa_id: deleteTarget.empresa_id },
    })
    setSuccess(`Perfil de "${deleteTarget.nombre_completo}" eliminado.`)
    setDeleteTarget(null)
    setDeleting(false)
    load()
  }

  const filtered = users.filter((u) => {
    const empresa = companies[u.empresa_id] ?? ''
    const matchesSearch  = u.nombre_completo.toLowerCase().includes(search.toLowerCase()) || empresa.toLowerCase().includes(search.toLowerCase())
    const matchesEmpresa = filterEmpresa ? u.empresa_id === filterEmpresa : true
    const matchesRol     = filterRol ? u.rol === filterRol : true
    const matchesActivo  = filterActivo === 'activo' ? u.activo : filterActivo === 'inactivo' ? !u.activo : true
    const matchesSA      = filterSA === 'si' ? u.es_super_admin : filterSA === 'no' ? !u.es_super_admin : true
    return matchesSearch && matchesEmpresa && matchesRol && matchesActivo && matchesSA
  })

  const hayFiltros = search || filterEmpresa || filterRol || filterActivo || filterSA
  const empresasUnicas = Object.entries(companies).sort((a, b) => a[1].localeCompare(b[1]))

  function generarClave(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%&'
    const arr = new Uint8Array(14)
    crypto.getRandomValues(arr)
    return Array.from(arr).map((b) => chars[b % chars.length]).join('')
  }

  function abrirCrear() {
    const primeraEmpresa = empresasUnicas[0]?.[0] ?? ''
    resetCreate({ empresa_id: primeraEmpresa, rol: 'empleado', password: generarClave() })
    setCreateError(null)
    setCreateOpen(true)
  }

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="bg-gradient-to-r from-indigo-50 to-blue-50 border border-indigo-200 rounded-2xl p-6 mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <span>👥</span> Usuarios de la plataforma
            </h1>
            <p className="text-sm text-gray-500 mt-1">{users.length} usuarios en total</p>
          </div>
          <Button onClick={abrirCrear}>
            + Nuevo usuario
          </Button>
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
        <input
          type="text"
          placeholder="Buscar por nombre o empresa..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 w-56"
        />
        <select value={filterEmpresa} onChange={(e) => setFilterEmpresa(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">Todas las empresas</option>
          {empresasUnicas.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
        </select>
        <select value={filterRol} onChange={(e) => setFilterRol(e.target.value as FilterRol)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">Todos los roles</option>
          <option value="admin">Admin</option>
          <option value="supervisor">Supervisor</option>
          <option value="empleado">Empleado</option>
        </select>
        <select value={filterActivo} onChange={(e) => setFilterActivo(e.target.value as FilterActivo)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">Todos los estados</option>
          <option value="activo">Activo</option>
          <option value="inactivo">Inactivo</option>
        </select>
        <select value={filterSA} onChange={(e) => setFilterSA(e.target.value as FilterSA)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">Super Admin: todos</option>
          <option value="si">Super Admin: Sí</option>
          <option value="no">Super Admin: No</option>
        </select>
        {hayFiltros && (
          <button onClick={() => { setSearch(''); setFilterEmpresa(''); setFilterRol(''); setFilterActivo(''); setFilterSA('') }}
            className="text-sm text-gray-500 hover:text-gray-700 underline">
            Limpiar ({filtered.length})
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  {['Usuario', 'Empresa', 'Rol', 'Super Admin', 'Estado', 'Registrado', 'Acciones'].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filtered.map((u) => (
                  <tr key={u.id} className={`hover:bg-blue-50/30 transition-colors ${u.id === me?.id ? 'bg-primary-50/30' : ''}`}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">
                        {u.nombre_completo}
                        {u.id === me?.id && <span className="ml-2 text-xs text-primary-500">(tú)</span>}
                      </p>
                      {u.telefono && <p className="text-xs text-gray-400">{u.telefono}</p>}
                    </td>
                    <td className="px-4 py-3 text-gray-500 text-xs">{companies[u.empresa_id] ?? '—'}</td>
                    <td className="px-4 py-3">
                      <Badge variant={u.rol === 'admin' ? 'info' : 'neutral'}>{ROLE_LABEL[u.rol] ?? u.rol}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      {u.es_super_admin
                        ? <span className="px-2 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs font-semibold">Super Admin</span>
                        : <span className="text-gray-300 text-xs">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.activo ? 'success' : 'neutral'}>{u.activo ? 'Activo' : 'Inactivo'}</Badge>
                    </td>
                    <td className="px-4 py-3 text-gray-400 text-xs">{formatDateTime(u.creado_en)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button onClick={() => setDetailTarget(u)} title="Ver información completa"
                          className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors text-base">
                          👁️
                        </button>
                        {u.id !== me?.id && (
                          <>
                            <button onClick={() => openEdit(u)} title="Editar usuario"
                              className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-50 hover:text-blue-700 transition-colors text-base">
                              ✏️
                            </button>
                            <button onClick={() => { setResetTarget(u); setResetError(null); resetResetForm() }}
                              title="Resetear contraseña (el usuario deberá cambiarla al iniciar sesión)"
                              className="p-1.5 rounded-lg text-amber-500 hover:bg-amber-50 hover:text-amber-700 transition-colors text-base">
                              🔑
                            </button>
                            <button onClick={() => toggleSuperAdmin(u.id, u.es_super_admin)}
                              title={u.es_super_admin ? 'Revocar Super Admin' : 'Conceder Super Admin'}
                              className={`p-1.5 rounded-lg transition-colors text-base ${u.es_super_admin ? 'text-yellow-500 hover:bg-yellow-50 hover:text-yellow-700' : 'text-gray-400 hover:bg-yellow-50 hover:text-yellow-600'}`}>
                              {u.es_super_admin ? '⭐' : '☆'}
                            </button>
                            <button onClick={() => toggleActive(u.id, u.activo)}
                              title={u.activo ? 'Desactivar cuenta' : 'Activar cuenta'}
                              className={`p-1.5 rounded-lg transition-colors text-base ${u.activo ? 'text-green-500 hover:bg-red-50 hover:text-red-600' : 'text-red-400 hover:bg-green-50 hover:text-green-600'}`}>
                              {u.activo ? '✅' : '🚫'}
                            </button>
                            <button onClick={() => { setDeleteTarget(u); setDeleteError(null) }} title="Eliminar perfil"
                              className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 transition-colors text-base">
                              🗑️
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <p className="text-center text-gray-400 py-12">
                {hayFiltros ? 'Sin resultados para esos filtros.' : 'Sin usuarios registrados.'}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Modal: crear usuario */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Crear nuevo usuario">
        <form onSubmit={handleCreate(onCreate, (errs) => console.log('[Crear usuario] errores de validación:', errs))} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Nombre completo" error={createErrors.nombre_completo?.message} {...regCreate('nombre_completo')} />
            <Input label="Teléfono" placeholder="+34 600 000 000" error={createErrors.telefono?.message} {...regCreate('telefono')} />
          </div>
          <Input label="Email" type="email" error={createErrors.email?.message} {...regCreate('email')} />
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-gray-700">Contraseña</span>
              <button type="button" onClick={() => setCreateValue('password', generarClave())}
                className="text-xs text-primary-600 hover:underline">
                🔁 Generar nueva
              </button>
            </div>
            <PasswordInput error={createErrors.password?.message} {...regCreate('password')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Empresa</label>
              <Controller
                control={createControl}
                name="empresa_id"
                render={({ field }) => (
                  <select
                    {...field}
                    className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    {empresasUnicas.map(([id, nombre]) => (
                      <option key={id} value={id}>{nombre}</option>
                    ))}
                  </select>
                )}
              />
              {createErrors.empresa_id && <p className="text-xs text-red-500">{createErrors.empresa_id.message}</p>}
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Rol</label>
              <Controller
                control={createControl}
                name="rol"
                render={({ field }) => (
                  <select
                    {...field}
                    className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    <option value="empleado">Empleado</option>
                    <option value="supervisor">Supervisor</option>
                    <option value="admin">Administrador</option>
                  </select>
                )}
              />
            </div>
          </div>
          {createError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{createError}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button type="submit" loading={isCreating}>Crear usuario</Button>
          </div>
        </form>
      </Modal>

      {/* Modal: editar usuario */}
      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title="Editar usuario" size="sm">
        {editTarget && (
          <form onSubmit={handleEdit(onEdit)} className="flex flex-col gap-4">
            <Input label="Nombre completo" error={editErrors.nombre_completo?.message} {...regEdit('nombre_completo')} />
            <Input label="Teléfono" placeholder="+34 600 000 000" error={editErrors.telefono?.message} {...regEdit('telefono')} />
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Rol</label>
              <select className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                {...regEdit('rol')}>
                <option value="empleado">Empleado</option>
                <option value="supervisor">Supervisor</option>
                <option value="admin">Administrador</option>
              </select>
            </div>
            {editError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{editError}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" type="button" onClick={() => setEditTarget(null)}>Cancelar</Button>
              <Button type="submit" loading={isEditing}>Guardar cambios</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: ver detalle */}
      <Modal open={!!detailTarget} onClose={() => setDetailTarget(null)} title="Información del usuario">
        {detailTarget && (
          <div className="flex flex-col gap-5">
            {/* Cabecera del perfil */}
            <div className="flex items-center gap-4 p-4 bg-gradient-to-r from-indigo-50 to-blue-50 rounded-xl border border-indigo-100">
              <div className="w-14 h-14 rounded-full bg-indigo-200 flex items-center justify-center text-2xl font-bold text-indigo-700 shrink-0">
                {detailTarget.nombre_completo.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-base font-bold text-gray-900 truncate">{detailTarget.nombre_completo}</p>
                <p className="text-sm text-gray-500 truncate">{detailTarget.email ?? 'Sin email registrado'}</p>
                <div className="flex items-center gap-2 mt-1">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${detailTarget.activo ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                    {detailTarget.activo ? '● Activo' : '● Inactivo'}
                  </span>
                  {detailTarget.es_super_admin && (
                    <span className="px-2 py-0.5 bg-yellow-100 text-yellow-700 rounded-full text-xs font-semibold">⭐ Super Admin</span>
                  )}
                  {detailTarget.debe_cambiar_clave && (
                    <span className="px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full text-xs font-semibold">🔐 Clave temporal</span>
                  )}
                </div>
              </div>
            </div>

            {/* Datos de contacto */}
            <section>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Contacto</p>
              <div className="grid grid-cols-2 gap-3">
                <DetailCard icon="📧" label="Correo electrónico" value={detailTarget.email ?? '—'} />
                <DetailCard icon="📱" label="Teléfono" value={detailTarget.telefono ?? '—'} />
              </div>
            </section>

            {/* Datos de acceso y rol */}
            <section>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Rol y acceso</p>
              <div className="grid grid-cols-2 gap-3">
                <DetailCard icon="🏢" label="Empresa" value={companies[detailTarget.empresa_id] ?? '—'} />
                <DetailCard icon="👤" label="Rol" value={ROLE_LABEL[detailTarget.rol] ?? detailTarget.rol} />
                <DetailCard icon="🛡️" label="Privilegios" value={detailTarget.es_super_admin ? 'Super Administrador de plataforma' : 'Usuario estándar'} />
                <DetailCard icon="🔐" label="Contraseña" value={detailTarget.debe_cambiar_clave ? 'Temporal — debe cambiarse' : 'Establecida por el usuario'} highlight={detailTarget.debe_cambiar_clave} />
              </div>
            </section>

            {/* Cuenta */}
            <section>
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Cuenta</p>
              <div className="grid grid-cols-2 gap-3">
                <DetailCard icon="📅" label="Fecha de registro" value={formatDateTime(detailTarget.creado_en)} />
                <DetailCard icon="✅" label="Estado de la cuenta" value={detailTarget.activo ? 'Cuenta activa' : 'Cuenta desactivada'} />
              </div>
            </section>

            <div className="flex justify-end pt-1">
              <Button variant="secondary" onClick={() => setDetailTarget(null)}>Cerrar</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: resetear contraseña */}
      <Modal open={!!resetTarget} onClose={() => setResetTarget(null)} title="Resetear contraseña" size="sm">
        {resetTarget && (
          <form onSubmit={handleResetSubmit(onResetPassword)} className="flex flex-col gap-4">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
              <strong>{resetTarget.nombre_completo}</strong> recibirá esta contraseña temporal.
              Al iniciar sesión, el sistema le obligará a cambiarla de inmediato.
            </div>
            <PasswordInput
              label="Nueva contraseña temporal"
              placeholder="Mínimo 8 caracteres"
              error={resetErrors.nueva_clave?.message}
              {...regReset('nueva_clave')}
            />
            <PasswordInput
              label="Confirmar contraseña"
              placeholder="Repite la contraseña"
              error={resetErrors.confirmar_clave?.message}
              {...regReset('confirmar_clave')}
            />
            {resetError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{resetError}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" type="button" onClick={() => setResetTarget(null)}>Cancelar</Button>
              <Button type="submit" loading={isResetting}>Resetear contraseña</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: confirmar eliminación */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Eliminar usuario" size="sm">
        {deleteTarget && (
          <div className="flex flex-col gap-4">
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
              <p className="text-sm text-red-800">
                ¿Estás seguro de que quieres eliminar el perfil de <strong>"{deleteTarget.nombre_completo}"</strong>?
              </p>
              <p className="text-xs text-red-600 mt-2">Esto elimina el perfil pero no la cuenta de autenticación.</p>
            </div>
            {deleteError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{deleteError}</p>}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Cancelar</Button>
              <Button variant="danger" loading={deleting} onClick={onDelete}>Sí, eliminar perfil</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function DetailCard({ icon, label, value, highlight = false }: {
  icon: string; label: string; value: string; highlight?: boolean
}) {
  return (
    <div className={`flex items-start gap-3 p-3 rounded-xl border ${highlight ? 'bg-amber-50 border-amber-200' : 'bg-gray-50 border-gray-100'}`}>
      <span className="text-lg shrink-0 mt-0.5">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-gray-400 font-medium">{label}</p>
        <p className={`text-sm font-semibold break-all leading-snug ${highlight ? 'text-amber-700' : 'text-gray-800'}`}>{value}</p>
      </div>
    </div>
  )
}
