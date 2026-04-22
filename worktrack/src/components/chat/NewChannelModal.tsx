import { useState, useEffect } from 'react'
import { useChatStore, type CompanyUser } from '../../stores/chatStore'
import { useAuthStore } from '../../stores/authStore'
import { clsx } from 'clsx'

interface Props {
  mode: 'channel' | 'direct'
  onClose: () => void
  onCreated: (channelId: string) => void
}

const ROLE_LABEL: Record<string, string> = {
  admin: 'Administrador',
  supervisor: 'Supervisor',
  empleado: 'Empleado',
}

export function NewChannelModal({ mode, onClose, onCreated }: Props) {
  const { user } = useAuthStore()
  const { companyUsers, fetchCompanyUsers, createChannel, createDirectChannel } = useChatStore()
  const [name, setName] = useState('')
  const [type, setType] = useState<'grupo' | 'anuncio'>('grupo')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const myId = user?.id ?? ''
  const role = user?.profile.rol ?? 'empleado'
  const others = companyUsers.filter((u) => u.id !== myId)

  useEffect(() => { fetchCompanyUsers() }, [])

  function toggleUser(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (mode === 'direct') {
        // Solo un usuario en DM
        return new Set([id])
      }
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  async function handleSubmit() {
    setError(null)
    if (mode === 'channel' && !name.trim()) {
      setError('El nombre del canal es obligatorio.')
      return
    }
    if (selectedIds.size === 0) {
      setError('Selecciona al menos un participante.')
      return
    }
    setLoading(true)
    try {
      let channelId: string
      if (mode === 'direct') {
        const otherId = [...selectedIds][0]
        const otherUser = others.find((u) => u.id === otherId)
        channelId = await createDirectChannel(otherId, otherUser?.nombre_completo ?? 'Usuario')
      } else {
        channelId = await createChannel(name.trim(), type, [...selectedIds])
      }
      onCreated(channelId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear el canal.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm px-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h3 className="text-base font-semibold text-gray-900">
            {mode === 'direct' ? 'Nuevo mensaje directo' : 'Nuevo canal'}
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Nombre y tipo (solo para canal) */}
          {mode === 'channel' && (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Nombre del canal</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ej: marketing-team"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              {role === 'admin' && (
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Tipo de canal</label>
                  <div className="flex gap-2">
                    {(['grupo', 'anuncio'] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => setType(t)}
                        className={clsx(
                          'flex-1 py-2 rounded-xl text-xs font-medium border transition-colors',
                          type === t
                            ? 'bg-primary-600 text-white border-primary-600'
                            : 'border-gray-300 text-gray-600 hover:bg-gray-50'
                        )}
                      >
                        {t === 'grupo' ? '👥 Grupo' : '📢 Anuncio'}
                      </button>
                    ))}
                  </div>
                  {type === 'anuncio' && (
                    <p className="text-xs text-gray-400 mt-1">Solo admins pueden escribir en canales de anuncio.</p>
                  )}
                </div>
              )}
            </>
          )}

          {/* Selector de usuarios */}
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-2">
              {mode === 'direct' ? 'Selecciona un usuario' : 'Agregar participantes'}
            </label>
            <div className="space-y-1 max-h-64 overflow-y-auto border border-gray-200 rounded-xl p-1">
              {others.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-4">Sin usuarios disponibles</p>
              ) : (
                others.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => toggleUser(u.id)}
                    className={clsx(
                      'flex items-center gap-3 w-full px-3 py-2 rounded-lg text-left transition-colors',
                      selectedIds.has(u.id) ? 'bg-primary-50 border border-primary-200' : 'hover:bg-gray-50'
                    )}
                  >
                    <div className={clsx(
                      'w-5 h-5 rounded border flex items-center justify-center shrink-0',
                      mode === 'direct' ? 'rounded-full' : 'rounded',
                      selectedIds.has(u.id) ? 'bg-primary-600 border-primary-600' : 'border-gray-300'
                    )}>
                      {selectedIds.has(u.id) && <span className="text-white text-xs">✓</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{u.nombre_completo}</p>
                      <p className="text-xs text-gray-400">{ROLE_LABEL[u.rol] ?? u.rol}</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {error && <p className="text-xs text-danger-600">{error}</p>}
        </div>

        <div className="px-6 py-4 border-t border-gray-100 flex gap-3">
          <button onClick={onClose} className="flex-1 py-2 rounded-xl border border-gray-300 text-sm text-gray-700 hover:bg-gray-50">
            Cancelar
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading}
            className="flex-1 py-2 rounded-xl bg-primary-600 text-white text-sm hover:bg-primary-700 disabled:opacity-60"
          >
            {loading ? 'Creando...' : mode === 'direct' ? 'Iniciar chat' : 'Crear canal'}
          </button>
        </div>
      </div>
    </div>
  )
}
