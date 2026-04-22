import { useEffect, useRef, useState } from 'react'
import { useChatStore, type ChatMessage } from '../../stores/chatStore'
import { useAuthStore } from '../../stores/authStore'
import { supabase } from '../../lib/supabase'
import { ChannelList } from '../../components/chat/ChannelList'
import { MessageThread } from '../../components/chat/MessageThread'
import { MessageInput } from '../../components/chat/MessageInput'
import { NewChannelModal } from '../../components/chat/NewChannelModal'
import { useToast } from '../../components/ui/Toast'

export function ChatPage() {
  const { user } = useAuthStore()
  const { showToast } = useToast()
  const {
    channels, activeChannelId, messages, loadingChannels, loadingMessages,
    fetchChannels, setActiveChannel, sendMessage, appendRealtimeMessage,
    companyUsers, fetchCompanyUsers,
  } = useChatStore()

  const [modal, setModal] = useState<'channel' | 'direct' | null>(null)
  const [showThread, setShowThread] = useState(false) // móvil: alterna entre lista y hilo
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)

  useEffect(() => {
    fetchChannels()
    fetchCompanyUsers()
  }, [])

  // Suscripción Realtime al canal activo
  useEffect(() => {
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current)
      channelRef.current = null
    }
    if (!activeChannelId) return

    const ch = supabase
      .channel(`chat:${activeChannelId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'mensajes',
          filter: `canal_id=eq.${activeChannelId}`,
        },
        async (payload) => {
          const msg = payload.new as ChatMessage
          // Enriquecer con nombre del sender si no somos nosotros
          if (msg.enviado_por !== user?.id) {
            const { data } = await supabase
              .from('perfiles')
              .select('nombre_completo, foto_url')
              .eq('id', msg.enviado_por)
              .single()
            appendRealtimeMessage({ ...msg, sender: data ?? undefined })
          } else {
            appendRealtimeMessage(msg)
          }
        }
      )
      .subscribe()

    channelRef.current = ch
    return () => { supabase.removeChannel(ch); channelRef.current = null }
  }, [activeChannelId])

  // Suscripción Realtime a todos los canales (para notificar mensajes nuevos en otros canales)
  useEffect(() => {
    if (!user) return
    const ch = supabase
      .channel(`chat:all:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'mensajes' },
        (payload) => {
          const msg = payload.new as ChatMessage
          if (msg.canal_id !== activeChannelId) {
            appendRealtimeMessage(msg)
            const canal = channels.find((c) => c.id === msg.canal_id)
            if (canal) showToast(`Nuevo mensaje en #${canal.nombre}`, 'info')
          }
        }
      )
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [user?.id, activeChannelId, channels.length])

  function handleSelectChannel(id: string) {
    setActiveChannel(id)
    setShowThread(true) // en móvil, mostrar el hilo
  }

  async function handleSend(content: string) {
    if (!activeChannelId) return
    try {
      await sendMessage(activeChannelId, content)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al enviar el mensaje', 'danger')
    }
  }

  function handleModalCreated(channelId: string) {
    setModal(null)
    handleSelectChannel(channelId)
  }

  const activeChannel = channels.find((c) => c.id === activeChannelId)

  function resolveChannelName(ch: typeof activeChannel) {
    if (!ch || ch.tipo !== 'directo') return ch?.nombre ?? ''
    const dmMatch = ch.nombre.match(/^dm:(.+)$/)
    if (dmMatch) {
      const other = companyUsers.find((u) => u.id === dmMatch[1])
      return other?.nombre_completo ?? 'Mensaje directo'
    }
    return ch.nombre
  }
  const rol = user?.profile.rol ?? 'empleado'
  const canWrite = activeChannel?.tipo !== 'anuncio' || rol === 'admin'

  return (
    <div className="flex h-full overflow-hidden">
      {/* Panel izquierdo: lista de canales */}
      <div className={`
        w-full md:w-72 lg:w-80 shrink-0 flex flex-col
        ${showThread ? 'hidden md:flex' : 'flex'}
      `}>
        <ChannelList
          channels={channels}
          activeId={activeChannelId}
          onSelect={handleSelectChannel}
          onNew={() => setModal('channel')}
          onNewDirect={() => setModal('direct')}
          loading={loadingChannels}
          companyUsers={companyUsers}
          currentUserId={user?.id ?? ''}
        />
      </div>

      {/* Panel derecho: hilo de mensajes */}
      <div className={`
        flex-1 flex flex-col overflow-hidden
        ${!showThread ? 'hidden md:flex' : 'flex'}
      `}>
        {activeChannel ? (
          <>
            <div className="flex-1 overflow-hidden">
              <MessageThread
                messages={messages}
                loading={loadingMessages}
                channelName={resolveChannelName(activeChannel)}
                channelType={activeChannel.tipo}
                onBack={() => setShowThread(false)}
              />
            </div>
            {canWrite ? (
              <MessageInput
                onSend={handleSend}
                placeholder={
                  activeChannel.tipo === 'anuncio'
                    ? 'Escribe un anuncio...'
                    : 'Escribe un mensaje... (Enter para enviar)'
                }
              />
            ) : (
              <div className="px-4 py-3 border-t border-gray-200 bg-gray-50 text-center">
                <p className="text-xs text-gray-400">Solo los administradores pueden escribir en este canal.</p>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-gray-400">
            <p className="text-5xl mb-4">💬</p>
            <p className="text-sm font-medium text-gray-600">Selecciona un canal</p>
            <p className="text-xs text-gray-400 mt-1">o inicia un mensaje directo</p>
          </div>
        )}
      </div>

      {/* Modales */}
      {modal && (
        <NewChannelModal
          mode={modal}
          onClose={() => setModal(null)}
          onCreated={handleModalCreated}
        />
      )}
    </div>
  )
}
