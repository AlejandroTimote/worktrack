import { clsx } from 'clsx'
import type { ChatChannel, CompanyUser } from '../../stores/chatStore'
import { useAuthStore } from '../../stores/authStore'

interface Props {
  channels: ChatChannel[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onNewDirect: () => void
  loading: boolean
  companyUsers: CompanyUser[]
  currentUserId: string
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function resolveDmName(ch: ChatChannel, companyUsers: CompanyUser[], currentUserId: string): string {
  if (ch.tipo !== 'directo') return ch.nombre
  // Nombre heredado: "dm:{uuid}" — resolver al nombre del otro usuario
  const dmMatch = ch.nombre.match(/^dm:(.+)$/)
  if (dmMatch) {
    const otherId = dmMatch[1]
    if (UUID_RE.test(otherId)) {
      const other = companyUsers.find((u) => u.id === otherId)
      return other?.nombre_completo ?? 'Usuario'
    }
  }
  return ch.nombre
}

const TYPE_LABEL: Record<string, string> = {
  directo: '💬',
  grupo: '👥',
  anuncio: '📢',
}

export function ChannelList({ channels, activeId, onSelect, onNew, onNewDirect, loading, companyUsers, currentUserId }: Props) {
  const { user } = useAuthStore()
  const role = user?.profile.rol ?? 'empleado'

  const groups = {
    anuncio: channels.filter((c) => c.tipo === 'anuncio'),
    grupo: channels.filter((c) => c.tipo === 'grupo'),
    directo: channels.filter((c) => c.tipo === 'directo'),
  }

  return (
    <div className="flex flex-col h-full bg-white border-r border-gray-200">
      {/* Cabecera */}
      <div className="px-4 py-4 border-b border-gray-100">
        <h2 className="text-sm font-bold text-gray-900 mb-3">Mensajes</h2>
        <div className="flex gap-2">
          {(role === 'admin' || role === 'supervisor') && ( /* empleado no puede crear canales */
            <button
              onClick={onNew}
              className="flex-1 text-xs bg-primary-600 text-white rounded-lg py-1.5 px-2 hover:bg-primary-700 transition-colors"
            >
              + Nuevo canal
            </button>
          )}
          <button
            onClick={onNewDirect}
            className="flex-1 text-xs border border-gray-300 text-gray-700 rounded-lg py-1.5 px-2 hover:bg-gray-50 transition-colors"
          >
            + Mensaje directo
          </button>
        </div>
      </div>

      {/* Lista */}
      <div className="flex-1 overflow-y-auto py-2">
        {loading ? (
          <div className="flex justify-center py-8">
            <span className="h-5 w-5 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : channels.length === 0 ? (
          <p className="text-center text-xs text-gray-400 py-8 px-4">
            Aún no tienes canales.<br />Pide a tu administrador que te agregue.
          </p>
        ) : (
          <>
            {(['anuncio', 'grupo', 'directo'] as const).map((type) => {
              const items = groups[type]
              if (items.length === 0) return null
              const sectionLabel = type === 'anuncio' ? 'Anuncios' : type === 'grupo' ? 'Grupos' : 'Mensajes directos'
              return (
                <div key={type} className="mb-2">
                  <p className="px-4 py-1 text-xs font-semibold text-gray-400 uppercase tracking-wider">
                    {sectionLabel}
                  </p>
                  {items.map((ch) => (
                    <button
                      key={ch.id}
                      onClick={() => onSelect(ch.id)}
                      className={clsx(
                        'flex items-center gap-2.5 w-full px-4 py-2.5 text-left transition-colors',
                        activeId === ch.id
                          ? 'bg-primary-50 border-r-2 border-primary-600'
                          : 'hover:bg-gray-50'
                      )}
                    >
                      <span className="text-base shrink-0">{TYPE_LABEL[ch.tipo]}</span>
                      <span className={clsx(
                        'flex-1 text-sm truncate',
                        activeId === ch.id ? 'text-primary-700 font-semibold' : 'text-gray-700'
                      )}>
                        {resolveDmName(ch, companyUsers, currentUserId)}
                      </span>
                      {ch.hasUnread && (
                        <span className="w-2 h-2 rounded-full bg-primary-500 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}
