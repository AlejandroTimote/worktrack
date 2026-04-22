/**
 * AuditoriaPage.tsx
 * -----------------
 * Registro completo de auditoría para el super admin.
 * Muestra quién hizo qué, cuándo y desde qué dispositivo/navegador.
 *
 * Columnas de contexto técnico (desde metadatos):
 *   - Navegador y versión
 *   - Sistema operativo
 *   - Tipo de dispositivo (computador / tablet / móvil)
 *   - IP (cuando está disponible, viene de Edge Functions en datos_nuevos)
 *
 * Conexiones:
 *   - migrations/010_audit_plans_roles.sql → tabla registros_auditoria
 *   - migrations/014_email_and_audit_meta.sql → columna metadatos
 *   - src/lib/auditoria.ts → escritura de registros desde frontend
 *   - supabase/functions/check-in|check-out → escritura desde Edge Functions
 */

import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { formatDateTime } from '../../utils/formatters'
import { browserIcon, deviceIcon } from '../../utils/deviceInfo'

interface AuditMeta {
  navegador?:         string
  sistema_operativo?: string
  tipo_dispositivo?:  string
  plataforma?:        string
  user_agent?:        string
}

interface RegistroAuditoria {
  id:               string
  usuario_id:       string | null
  usuario_email:    string
  accion:           string
  entidad:          string
  registro_id:      string | null
  descripcion:      string
  datos_anteriores: Record<string, unknown> | null
  datos_nuevos:     Record<string, unknown> | null
  metadatos:        AuditMeta
  creado_en:        string
}

/* ─── Estilos de acciones ─────────────────────────────────── */
const ACCION_STYLES: Record<string, { bg: string; label: string }> = {
  crear:             { bg: 'bg-emerald-100 text-emerald-700',  label: 'Crear'          },
  actualizar:        { bg: 'bg-blue-100 text-blue-700',        label: 'Actualizar'     },
  editar:            { bg: 'bg-blue-100 text-blue-700',        label: 'Editar'         },
  eliminar:          { bg: 'bg-red-100 text-red-700',          label: 'Eliminar'       },
  cambio_plan:       { bg: 'bg-purple-100 text-purple-700',    label: 'Cambio plan'    },
  toggle_superadmin: { bg: 'bg-yellow-100 text-yellow-700',    label: 'Super admin'    },
  toggle_activo:     { bg: 'bg-orange-100 text-orange-700',    label: 'Toggle activo'  },
  login:             { bg: 'bg-gray-100 text-gray-600',        label: 'Login'          },
  logout:            { bg: 'bg-slate-100 text-slate-600',      label: 'Logout'         },
  entrada:           { bg: 'bg-teal-100 text-teal-700',        label: 'Entrada'        },
  salida:            { bg: 'bg-cyan-100 text-cyan-700',        label: 'Salida'         },
  reset_password:    { bg: 'bg-amber-100 text-amber-700',      label: 'Reset clave'    },
}

const ENTIDADES = ['empresa', 'usuario', 'plan', 'perfil', 'sistema', 'asistencia', 'rol']
const ACCIONES  = Object.keys(ACCION_STYLES)
const PAGE_SIZE = 50

/* ─── Helpers de extracción de IP ───────────────────────────
   La IP puede venir de:
   - datos_nuevos.direccion_ip  (check-in / check-out)
   - metadatos.ip               (si se añade en futuras versiones)
*/
function extractIP(r: RegistroAuditoria): string | null {
  const ip = (r.datos_nuevos?.['direccion_ip'] as string | undefined) ??
             (r.metadatos?.['ip'] as string | undefined) ?? null
  return ip && ip !== 'unknown' ? ip : null
}

/* ─── Componentes auxiliares ─────────────────────────────── */
function AccionBadge({ accion }: { accion: string }) {
  const style = ACCION_STYLES[accion] ?? { bg: 'bg-gray-100 text-gray-600', label: accion }
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${style.bg}`}>
      {style.label}
    </span>
  )
}

function ContextChips({ meta, ip }: { meta: AuditMeta; ip: string | null }) {
  const hasMeta = meta?.navegador || meta?.sistema_operativo || meta?.tipo_dispositivo
  if (!hasMeta && !ip) return <span className="text-gray-300 text-xs">—</span>
  return (
    <div className="flex flex-wrap gap-1">
      {meta?.tipo_dispositivo && (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded text-xs" title={meta.tipo_dispositivo}>
          {deviceIcon(meta.tipo_dispositivo)}
        </span>
      )}
      {meta?.navegador && (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-gray-100 text-gray-600 rounded text-xs" title={meta.navegador}>
          {browserIcon(meta.navegador)}
          <span className="hidden xl:inline">{meta.navegador.split(' ')[0]}</span>
        </span>
      )}
      {ip && (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded text-xs font-mono" title="Dirección IP">
          {ip}
        </span>
      )}
    </div>
  )
}

/* ─── Componente principal ───────────────────────────────── */
export function AuditoriaPage() {
  const [registros, setRegistros]         = useState<RegistroAuditoria[]>([])
  const [loading, setLoading]             = useState(true)
  const [loadingMore, setLoadingMore]     = useState(false)
  const [hasMore, setHasMore]             = useState(false)
  const [detalle, setDetalle]             = useState<RegistroAuditoria | null>(null)

  const [busqueda, setBusqueda]           = useState('')
  const [filtroEntidad, setFiltroEntidad] = useState('')
  const [filtroAccion, setFiltroAccion]   = useState('')
  const [fechaDesde, setFechaDesde]       = useState('')
  const [fechaHasta, setFechaHasta]       = useState('')

  useEffect(() => { load(true) }, [busqueda, filtroEntidad, filtroAccion, fechaDesde, fechaHasta])

  async function load(reset: boolean) {
    reset ? setLoading(true) : setLoadingMore(true)
    const offset = reset ? 0 : registros.length

    let q = supabase
      .from('registros_auditoria')
      .select('*')
      .order('creado_en', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1)

    if (filtroEntidad) q = q.eq('entidad', filtroEntidad)
    if (filtroAccion)  q = q.eq('accion', filtroAccion)
    if (fechaDesde)    q = q.gte('creado_en', fechaDesde + 'T00:00:00.000Z')
    if (fechaHasta)    q = q.lte('creado_en', fechaHasta + 'T23:59:59.999Z')
    if (busqueda)      q = q.or(`descripcion.ilike.%${busqueda}%,usuario_email.ilike.%${busqueda}%`)

    const { data } = await q
    const nuevos = (data ?? []) as RegistroAuditoria[]
    setHasMore(nuevos.length === PAGE_SIZE)

    if (reset) { setRegistros(nuevos); setLoading(false) }
    else        { setRegistros((p) => [...p, ...nuevos]); setLoadingMore(false) }
  }

  function limpiarFiltros() {
    setBusqueda(''); setFiltroEntidad(''); setFiltroAccion('')
    setFechaDesde(''); setFechaHasta('')
  }

  const hayFiltros = busqueda || filtroEntidad || filtroAccion || fechaDesde || fechaHasta

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Cabecera */}
      <div className="bg-gradient-to-r from-slate-50 to-gray-50 border border-gray-200 rounded-2xl p-6 mb-6">
        <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
          <span>📋</span> Registro de Auditoría
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          Historial completo con navegador, sistema operativo, dispositivo e IP de cada acción.
        </p>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          <input type="text" placeholder="Buscar email, descripción..."
            value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
          <select value={filtroEntidad} onChange={(e) => setFiltroEntidad(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
            <option value="">Todas las entidades</option>
            {ENTIDADES.map((e) => <option key={e} value={e}>{e.charAt(0).toUpperCase() + e.slice(1)}</option>)}
          </select>
          <select value={filtroAccion} onChange={(e) => setFiltroAccion(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
            <option value="">Todas las acciones</option>
            {ACCIONES.map((a) => <option key={a} value={a}>{ACCION_STYLES[a]?.label ?? a}</option>)}
          </select>
          <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
          <input type="date" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
        </div>
        {hayFiltros && (
          <div className="mt-3 flex items-center gap-3">
            <span className="text-xs text-gray-400">{registros.length} resultado{registros.length !== 1 ? 's' : ''}</span>
            <button onClick={limpiarFiltros} className="text-xs text-primary-600 hover:underline">Limpiar filtros</button>
          </div>
        )}
      </div>

      {/* Tabla */}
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
                  {['Fecha / Hora', 'Usuario', 'Acción', 'Entidad', 'Descripción', 'Contexto', ''].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {registros.map((r) => {
                  const ip = extractIP(r)
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-4 py-3 text-xs text-gray-400 whitespace-nowrap">
                        {formatDateTime(r.creado_en)}
                      </td>
                      <td className="px-4 py-3 max-w-[150px]">
                        <p className="text-xs font-medium text-gray-700 truncate">{r.usuario_email || '—'}</p>
                      </td>
                      <td className="px-4 py-3">
                        <AccionBadge accion={r.accion} />
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs text-gray-500 capitalize">{r.entidad}</span>
                      </td>
                      <td className="px-4 py-3 max-w-xs">
                        <p className="text-xs text-gray-700 line-clamp-2">{r.descripcion}</p>
                      </td>
                      <td className="px-4 py-3">
                        <ContextChips meta={r.metadatos ?? {}} ip={ip} />
                      </td>
                      <td className="px-4 py-3">
                        <button onClick={() => setDetalle(r)}
                          className="text-xs text-primary-600 hover:underline whitespace-nowrap">
                          Ver →
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {registros.length === 0 && (
              <p className="text-center text-gray-400 py-12">
                {hayFiltros ? 'Sin registros con esos filtros.' : 'No hay registros de auditoría aún.'}
              </p>
            )}
          </div>

          {hasMore && (
            <div className="px-5 py-4 border-t border-gray-100 flex justify-center">
              <Button variant="secondary" size="sm" loading={loadingMore} onClick={() => load(false)}>
                Cargar más registros
              </Button>
            </div>
          )}
          {registros.length > 0 && !hasMore && (
            <p className="text-center text-xs text-gray-400 py-3">
              {registros.length} registro{registros.length !== 1 ? 's' : ''} en total
            </p>
          )}
        </div>
      )}

      {/* Modal: detalle completo */}
      <Modal open={!!detalle} onClose={() => setDetalle(null)} title="Detalle del registro" size="lg">
        {detalle && (() => {
          const ip   = extractIP(detalle)
          const meta = detalle.metadatos ?? {}
          return (
            <div className="flex flex-col gap-5">

              {/* Cabecera del evento */}
              <div className="flex flex-wrap gap-2 items-center">
                <AccionBadge accion={detalle.accion} />
                <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full text-xs capitalize">{detalle.entidad}</span>
                <span className="px-2 py-0.5 bg-gray-100 text-gray-500 rounded-full text-xs">{formatDateTime(detalle.creado_en)}</span>
              </div>

              {/* Descripción y usuario */}
              <div className="p-4 bg-gray-50 rounded-xl border border-gray-200">
                <p className="text-sm font-semibold text-gray-800">{detalle.descripcion}</p>
                {detalle.usuario_email && (
                  <p className="text-xs text-gray-400 mt-1">👤 {detalle.usuario_email}</p>
                )}
              </div>

              {/* Contexto técnico */}
              <section>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Contexto técnico</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <AuditContextCard icon={meta.tipo_dispositivo ? deviceIcon(meta.tipo_dispositivo) : '💻'}
                    label="Dispositivo" value={meta.tipo_dispositivo ?? '—'} />
                  <AuditContextCard icon={meta.navegador ? browserIcon(meta.navegador) : '🌐'}
                    label="Navegador" value={meta.navegador ?? '—'} />
                  <AuditContextCard icon="🖥️" label="Sistema operativo" value={meta.sistema_operativo ?? '—'} />
                  <AuditContextCard icon="📡" label="Plataforma" value={meta.plataforma ?? '—'} />
                </div>
                {ip && (
                  <div className="mt-3">
                    <AuditContextCard icon="🌍" label="Dirección IP" value={ip} mono />
                  </div>
                )}
                {meta.user_agent && (
                  <details className="mt-3">
                    <summary className="text-xs text-gray-400 cursor-pointer hover:text-gray-600">
                      Ver User-Agent completo
                    </summary>
                    <p className="mt-2 text-xs text-gray-500 font-mono bg-gray-50 rounded p-2 break-all border border-gray-200">
                      {meta.user_agent}
                    </p>
                  </details>
                )}
              </section>

              {/* Cambios */}
              {(detalle.datos_anteriores || detalle.datos_nuevos) && (
                <section>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">Cambios registrados</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {detalle.datos_anteriores && (
                      <div>
                        <p className="text-xs font-semibold text-red-600 mb-1.5 flex items-center gap-1">
                          <span>←</span> Estado anterior
                        </p>
                        <pre className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-800 overflow-x-auto whitespace-pre-wrap max-h-52">
                          {JSON.stringify(detalle.datos_anteriores, null, 2)}
                        </pre>
                      </div>
                    )}
                    {detalle.datos_nuevos && (
                      <div>
                        <p className="text-xs font-semibold text-emerald-600 mb-1.5 flex items-center gap-1">
                          <span>→</span> Estado nuevo
                        </p>
                        <pre className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-800 overflow-x-auto whitespace-pre-wrap max-h-52">
                          {JSON.stringify(detalle.datos_nuevos, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                </section>
              )}

              <div className="flex justify-end pt-1">
                <Button variant="secondary" onClick={() => setDetalle(null)}>Cerrar</Button>
              </div>
            </div>
          )
        })()}
      </Modal>
    </div>
  )
}

function AuditContextCard({ icon, label, value, mono = false }: {
  icon: string; label: string; value: string; mono?: boolean
}) {
  return (
    <div className="flex items-start gap-2.5 p-3 bg-gray-50 rounded-xl border border-gray-100">
      <span className="text-base shrink-0 mt-0.5">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-gray-400">{label}</p>
        <p className={`text-xs font-semibold text-gray-700 truncate ${mono ? 'font-mono' : ''}`}>{value}</p>
      </div>
    </div>
  )
}
