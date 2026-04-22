/**
 * PlanesPage.tsx
 * --------------
 * Página del super admin para gestionar los planes de suscripción
 * disponibles en WorkTrack.
 *
 * Funcionalidades:
 *   - Lista todos los planes con precio, límite, características y estado
 *   - Muestra cuántas empresas están en cada plan
 *   - Permite editar precio, límite, descripción, características y activo
 *   - Registra cada edición en la tabla de auditoría
 *   - Filtro por nombre y estado (activo/inactivo)
 *
 * Conexiones:
 *   - supabase/migrations/010_audit_plans_roles.sql → tablas planes + registros_auditoria
 *   - src/lib/auditoria.ts → helper registrarAuditoria
 *   - App.tsx → ruta /superadmin/planes
 */

import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { registrarAuditoria } from '../../lib/auditoria'

interface Plan {
  id:                string
  nombre:            string
  descripcion:       string
  precio_mensual:    number
  limite_empleados:  number | null
  caracteristicas:   string[]
  activo:            boolean
  creado_en:         string
}

interface EditForm {
  nombre:           string
  descripcion:      string
  precio_mensual:   string
  limite_empleados: string
  caracteristicas:  string  // una por línea
  activo:           boolean
}

const PLAN_STYLES: Record<string, { badge: string; header: string; icon: string }> = {
  free:       { badge: 'bg-gray-100 text-gray-700',    header: 'bg-gray-50 border-gray-200',     icon: '🆓' },
  starter:    { badge: 'bg-blue-100 text-blue-700',    header: 'bg-blue-50 border-blue-200',     icon: '🚀' },
  pro:        { badge: 'bg-purple-100 text-purple-700', header: 'bg-purple-50 border-purple-200', icon: '⭐' },
  enterprise: { badge: 'bg-yellow-100 text-yellow-700', header: 'bg-yellow-50 border-yellow-200', icon: '🏆' },
}

const EMPTY_FORM: EditForm = { nombre: '', descripcion: '', precio_mensual: '0', limite_empleados: '', caracteristicas: '', activo: true }

export function PlanesPage() {
  const [planes, setPlanes]             = useState<Plan[]>([])
  const [empresasPorPlan, setEmpresas]  = useState<Record<string, number>>({})
  const [loading, setLoading]           = useState(true)
  const [editPlan, setEditPlan]         = useState<Plan | null>(null)
  const [createOpen, setCreateOpen]     = useState(false)
  const [createId, setCreateId]         = useState('')
  const [form, setForm]                 = useState<EditForm | null>(null)
  const [createForm, setCreateForm]     = useState<EditForm>(EMPTY_FORM)
  const [saving, setSaving]             = useState(false)
  const [creating, setCreating]         = useState(false)
  const [error, setError]               = useState<string | null>(null)
  const [createError, setCreateError]   = useState<string | null>(null)
  const [success, setSuccess]           = useState<string | null>(null)
  const [searchTerm, setSearchTerm]     = useState('')
  const [filterActivo, setFilterActivo] = useState<'todos' | 'activo' | 'inactivo'>('todos')

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const [{ data: planesData }, { data: empresasData }] = await Promise.all([
      supabase.from('planes').select('*').order('precio_mensual', { ascending: true }),
      supabase.from('empresas').select('plan_suscripcion'),
    ])

    // Calcular cuántas empresas hay en cada plan
    const counts: Record<string, number> = {}
    for (const e of empresasData ?? []) {
      counts[e.plan_suscripcion] = (counts[e.plan_suscripcion] ?? 0) + 1
    }

    setPlanes((planesData ?? []) as Plan[])
    setEmpresas(counts)
    setLoading(false)
  }

  function openEdit(plan: Plan) {
    setEditPlan(plan)
    setForm({
      nombre:           plan.nombre,
      descripcion:      plan.descripcion,
      precio_mensual:   String(plan.precio_mensual),
      limite_empleados: plan.limite_empleados != null ? String(plan.limite_empleados) : '',
      caracteristicas:  plan.caracteristicas.join('\n'),
      activo:           plan.activo,
    })
    setError(null)
  }

  function closeEdit() {
    setEditPlan(null)
    setForm(null)
    setError(null)
  }

  async function handleSave() {
    if (!editPlan || !form) return
    setSaving(true)
    setError(null)

    const precio = parseFloat(form.precio_mensual)
    if (isNaN(precio) || precio < 0) {
      setError('El precio debe ser un número positivo.')
      setSaving(false)
      return
    }

    const limite = form.limite_empleados.trim() === ''
      ? null
      : parseInt(form.limite_empleados, 10)
    if (form.limite_empleados.trim() !== '' && (isNaN(limite as number) || (limite as number) < 1)) {
      setError('El límite de empleados debe ser un número entero positivo, o déjalo vacío para sin límite.')
      setSaving(false)
      return
    }

    const caracteristicas = form.caracteristicas
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0)

    const datosNuevos = {
      nombre:           form.nombre,
      descripcion:      form.descripcion,
      precio_mensual:   precio,
      limite_empleados: limite,
      caracteristicas,
      activo:           form.activo,
    }

    const { error: updateErr } = await supabase
      .from('planes')
      .update(datosNuevos)
      .eq('id', editPlan.id)

    if (updateErr) {
      setError('Error al guardar: ' + updateErr.message)
      setSaving(false)
      return
    }

    await registrarAuditoria({
      accion:           'actualizar',
      entidad:          'plan',
      registro_id:      editPlan.id,
      descripcion:      `Plan '${editPlan.nombre}' actualizado`,
      datos_anteriores: {
        nombre:           editPlan.nombre,
        descripcion:      editPlan.descripcion,
        precio_mensual:   editPlan.precio_mensual,
        limite_empleados: editPlan.limite_empleados,
        caracteristicas:  editPlan.caracteristicas,
        activo:           editPlan.activo,
      },
      datos_nuevos: datosNuevos,
    })

    setSuccess(`Plan '${form.nombre}' actualizado correctamente.`)
    closeEdit()
    load()
    setSaving(false)
  }

  async function handleCreate() {
    setCreating(true)
    setCreateError(null)

    const idTrimmed = createId.trim().toLowerCase().replace(/\s+/g, '_')
    if (!idTrimmed) { setCreateError('El identificador es obligatorio.'); setCreating(false); return }
    if (planes.find((p) => p.id === idTrimmed)) { setCreateError('Ya existe un plan con ese identificador.'); setCreating(false); return }

    const precio = parseFloat(createForm.precio_mensual)
    if (isNaN(precio) || precio < 0) { setCreateError('El precio debe ser un número positivo.'); setCreating(false); return }

    const limite = createForm.limite_empleados.trim() === '' ? null : parseInt(createForm.limite_empleados, 10)
    const caracteristicas = createForm.caracteristicas.split('\n').map((l) => l.trim()).filter((l) => l.length > 0)

    const { error: insertErr } = await supabase.from('planes').insert({
      id:               idTrimmed,
      nombre:           createForm.nombre,
      descripcion:      createForm.descripcion,
      precio_mensual:   precio,
      limite_empleados: limite,
      caracteristicas,
      activo:           createForm.activo,
    })

    if (insertErr) { setCreateError('Error al crear: ' + insertErr.message); setCreating(false); return }

    await registrarAuditoria({
      accion:      'crear',
      entidad:     'plan',
      registro_id: idTrimmed,
      descripcion: `Plan '${createForm.nombre}' creado`,
      datos_nuevos: { id: idTrimmed, nombre: createForm.nombre, precio_mensual: precio, limite_empleados: limite },
    })

    setSuccess(`Plan '${createForm.nombre}' creado correctamente.`)
    setCreateOpen(false)
    setCreateForm(EMPTY_FORM)
    setCreateId('')
    load()
    setCreating(false)
  }

  const filtered = planes.filter((p) => {
    const matchesSearch = p.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.descripcion.toLowerCase().includes(searchTerm.toLowerCase())
    const matchesActivo =
      filterActivo === 'todos' ? true :
      filterActivo === 'activo' ? p.activo :
      !p.activo
    return matchesSearch && matchesActivo
  })

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Cabecera con gradiente */}
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl p-6 mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <span>💳</span> Gestión de Planes
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              {planes.length} planes configurados · {Object.values(empresasPorPlan).reduce((a, b) => a + b, 0)} empresas activas
            </p>
          </div>
          <Button onClick={() => { setCreateOpen(true); setCreateError(null); setCreateForm(EMPTY_FORM); setCreateId('') }}>
            + Nuevo plan
          </Button>
        </div>
      </div>

      {/* Banner de éxito */}
      {success && (
        <div className="mb-4 flex items-center justify-between p-3 bg-green-50 text-green-700 rounded-lg text-sm border border-green-200">
          <span>{success}</span>
          <button className="ml-2 text-green-500 font-bold hover:opacity-70" onClick={() => setSuccess(null)}>×</button>
        </div>
      )}

      {/* Filtros */}
      <div className="flex gap-3 mb-5">
        <input
          type="text"
          placeholder="Buscar plan..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 w-56"
        />
        <select
          value={filterActivo}
          onChange={(e) => setFilterActivo(e.target.value as 'todos' | 'activo' | 'inactivo')}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          <option value="todos">Todos</option>
          <option value="activo">Activos</option>
          <option value="inactivo">Inactivos</option>
        </select>
        {(searchTerm || filterActivo !== 'todos') && (
          <button
            onClick={() => { setSearchTerm(''); setFilterActivo('todos') }}
            className="text-sm text-gray-500 hover:text-gray-700 underline"
          >
            Limpiar
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {/* Grid de planes */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
            {filtered.map((plan) => {
              const styles = PLAN_STYLES[plan.id] ?? PLAN_STYLES['free']
              const numEmpresas = empresasPorPlan[plan.id] ?? 0
              return (
                <div
                  key={plan.id}
                  className={`rounded-xl border-2 overflow-hidden ${plan.activo ? 'opacity-100' : 'opacity-60'} ${styles.header}`}
                >
                  {/* Header */}
                  <div className={`px-4 py-3 border-b ${styles.header}`}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xl">{styles.icon}</span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${styles.badge}`}>
                        {plan.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-gray-900">{plan.nombre}</h3>
                    <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{plan.descripcion}</p>
                  </div>

                  {/* Cuerpo */}
                  <div className="bg-white px-4 py-3 space-y-2">
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl font-bold text-gray-900">${plan.precio_mensual}</span>
                      <span className="text-xs text-gray-400">/mes</span>
                    </div>
                    <p className="text-xs text-gray-500">
                      Límite: <strong>{plan.limite_empleados != null ? `${plan.limite_empleados} empleados` : 'Sin límite'}</strong>
                    </p>
                    <p className="text-xs text-gray-500">
                      Empresas en este plan: <strong className="text-gray-700">{numEmpresas}</strong>
                    </p>

                    {/* Características */}
                    <ul className="space-y-1 pt-1">
                      {plan.caracteristicas.map((c, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-xs text-gray-600">
                          <span className="text-green-500 shrink-0 mt-0.5">✓</span>
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Acciones */}
                  <div className="bg-white px-4 pb-4">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full"
                      onClick={() => openEdit(plan)}
                    >
                      ✏️ Editar plan
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Tabla resumen */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-100">
              <h2 className="text-sm font-semibold text-gray-700">Resumen de planes</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-100">
                  <tr>
                    {['Plan', 'Precio/mes', 'Límite empleados', 'Empresas', 'Estado'].map((h) => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((plan) => {
                    const styles = PLAN_STYLES[plan.id] ?? PLAN_STYLES['free']
                    return (
                      <tr key={plan.id} className="hover:bg-blue-50/30 transition-colors">
                        <td className="px-4 py-3">
                          <span className={`px-2 py-1 rounded-full text-xs font-semibold ${styles.badge}`}>
                            {plan.nombre}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-gray-900">
                          ${plan.precio_mensual.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-gray-600">
                          {plan.limite_empleados != null ? plan.limite_empleados : '∞ Sin límite'}
                        </td>
                        <td className="px-4 py-3 text-gray-700 font-medium">
                          {empresasPorPlan[plan.id] ?? 0}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${plan.activo ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                            {plan.activo ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {filtered.length === 0 && (
                <p className="text-center text-gray-400 py-10">No se encontraron planes con esos filtros.</p>
              )}
            </div>
          </div>
        </>
      )}

      {/* Modal: crear plan */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Nuevo plan" size="md">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Identificador <span className="text-gray-400 font-normal">(único, ej: business)</span></label>
            <input value={createId} onChange={(e) => setCreateId(e.target.value)} placeholder="business"
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-500" />
          </div>
          <Input label="Nombre del plan" value={createForm.nombre} onChange={(e) => setCreateForm({ ...createForm, nombre: e.target.value })} />
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Descripción</label>
            <textarea value={createForm.descripcion} onChange={(e) => setCreateForm({ ...createForm, descripcion: e.target.value })}
              rows={2} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Precio mensual (€/$)" type="number" min="0" step="0.01"
              value={createForm.precio_mensual} onChange={(e) => setCreateForm({ ...createForm, precio_mensual: e.target.value })} />
            <Input label="Límite de empleados (vacío = sin límite)" type="number" min="1"
              value={createForm.limite_empleados} onChange={(e) => setCreateForm({ ...createForm, limite_empleados: e.target.value })}
              placeholder="Sin límite" />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Características <span className="font-normal text-gray-400">(una por línea)</span></label>
            <textarea value={createForm.caracteristicas} onChange={(e) => setCreateForm({ ...createForm, caracteristicas: e.target.value })}
              rows={5} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-500 resize-y"
              placeholder="Fichaje básico&#10;Dashboard&#10;Historial 30 días" />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
            <input type="checkbox" checked={createForm.activo} onChange={(e) => setCreateForm({ ...createForm, activo: e.target.checked })}
              className="rounded border-gray-300 text-primary-600 focus:ring-primary-500" />
            Plan activo (visible para las empresas)
          </label>
          {createError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{createError}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancelar</Button>
            <Button onClick={handleCreate} loading={creating}>Crear plan</Button>
          </div>
        </div>
      </Modal>

      {/* Modal: editar plan */}
      {editPlan && form && (
        <Modal open={!!editPlan} onClose={closeEdit} title={`Editar plan: ${editPlan.nombre}`} size="md">
          <div className="flex flex-col gap-4">
            <Input
              label="Nombre del plan"
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            />
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Descripción</label>
              <textarea
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                rows={2}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Precio mensual (€/$)"
                type="number"
                min="0"
                step="0.01"
                value={form.precio_mensual}
                onChange={(e) => setForm({ ...form, precio_mensual: e.target.value })}
              />
              <Input
                label="Límite de empleados (vacío = sin límite)"
                type="number"
                min="1"
                value={form.limite_empleados}
                onChange={(e) => setForm({ ...form, limite_empleados: e.target.value })}
                placeholder="Sin límite"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">
                Características <span className="font-normal text-gray-400">(una por línea)</span>
              </label>
              <textarea
                value={form.caracteristicas}
                onChange={(e) => setForm({ ...form, caracteristicas: e.target.value })}
                rows={6}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary-500 resize-y"
                placeholder="Fichaje básico&#10;Dashboard&#10;Historial 30 días"
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.activo}
                onChange={(e) => setForm({ ...form, activo: e.target.checked })}
                className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              Plan activo (visible para las empresas)
            </label>

            {error && (
              <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 border border-red-200">{error}</p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" onClick={closeEdit}>Cancelar</Button>
              <Button onClick={handleSave} loading={saving}>Guardar cambios</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
