import { useEffect, useRef } from 'react'
import { clsx } from 'clsx'
import type { ChatMessage } from '../../stores/chatStore'
import { useAuthStore } from '../../stores/authStore'

function formatMessageTime(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()

  if (sameDay) return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function getInitials(name: string) {
  return name.split(' ').slice(0, 2).map((n) => n[0]).join('').toUpperCase()
}

function Avatar({ name, size = 'sm' }: { name: string; size?: 'sm' | 'md' }) {
  const colors = ['bg-blue-500', 'bg-green-500', 'bg-purple-500', 'bg-orange-500', 'bg-rose-500']
  const idx = name.charCodeAt(0) % colors.length
  const sz = size === 'sm' ? 'w-7 h-7 text-xs' : 'w-9 h-9 text-sm'
  return (
    <div className={clsx('rounded-full flex items-center justify-center text-white font-semibold shrink-0', colors[idx], sz)}>
      {getInitials(name)}
    </div>
  )
}

interface Props {
  messages: ChatMessage[]
  loading: boolean
  channelName: string
  channelType: 'directo' | 'grupo' | 'anuncio'
  onBack?: () => void
}

export function MessageThread({ messages, loading, channelName, channelType, onBack }: Props) {
  const { user } = useAuthStore()
  const bottomRef = useRef<HTMLDivElement>(null)
  const myId = user?.id ?? ''

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  // Agrupar mensajes consecutivos del mismo sender
  const grouped = messages.reduce<Array<{ sender_id: string; sender_name: string; items: ChatMessage[] }>>(
    (acc, msg) => {
      const last = acc[acc.length - 1]
      const senderName = msg.sender?.nombre_completo ?? 'Usuario'
      if (last && last.sender_id === msg.enviado_por) {
        last.items.push(msg)
      } else {
        acc.push({ sender_id: msg.enviado_por, sender_name: senderName, items: [msg] })
      }
      return acc
    },
    []
  )

  return (
    <div className="flex flex-col h-full">
      {/* Cabecera del hilo */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-200 bg-white shrink-0">
        {onBack && (
          <button onClick={onBack} className="text-gray-500 hover:text-gray-700 mr-1">
            ←
          </button>
        )}
        <span className="text-lg">
          {channelType === 'anuncio' ? '📢' : channelType === 'grupo' ? '👥' : '💬'}
        </span>
        <div>
          <p className="text-sm font-semibold text-gray-900">{channelName}</p>
          <p className="text-xs text-gray-400">
            {channelType === 'anuncio' ? 'Canal de anuncios' : channelType === 'grupo' ? 'Grupo' : 'Mensaje directo'}
          </p>
        </div>
      </div>

      {/* Mensajes */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-gray-50">
        {loading ? (
          <div className="flex justify-center py-12">
            <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 text-sm">
            <p className="text-3xl mb-2">💬</p>
            <p>Sé el primero en escribir</p>
          </div>
        ) : (
          grouped.map((group, gi) => {
            const isMe = group.sender_id === myId
            return (
              <div key={gi} className={clsx('flex gap-2.5', isMe && 'flex-row-reverse')}>
                {!isMe && <Avatar name={group.sender_name} />}
                <div className={clsx('flex flex-col gap-1 max-w-[75%]', isMe && 'items-end')}>
                  {!isMe && (
                    <p className="text-xs font-medium text-gray-500 px-1">{group.sender_name}</p>
                  )}
                  {group.items.map((msg, mi) => (
                    <div key={msg.id} className="flex flex-col gap-0.5">
                      <div
                        className={clsx(
                          'px-3.5 py-2 rounded-2xl text-sm',
                          isMe
                            ? 'bg-primary-600 text-white rounded-tr-sm'
                            : channelType === 'anuncio'
                            ? 'bg-warning-50 border border-warning-200 text-gray-800 rounded-tl-sm'
                            : 'bg-white border border-gray-200 text-gray-800 rounded-tl-sm',
                          gi > 0 && mi === 0 && !isMe && 'rounded-tl-2xl'
                        )}
                      >
                        {msg.contenido}
                      </div>
                      {mi === group.items.length - 1 && (
                        <p className={clsx('text-xs text-gray-400 px-1', isMe && 'text-right')}>
                          {formatMessageTime(msg.creado_en)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
