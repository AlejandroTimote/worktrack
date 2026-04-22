import { create } from 'zustand'
import { supabase } from '../lib/supabase'

export interface ChatMessage {
  id: string
  canal_id: string
  enviado_por: string
  contenido: string
  tipo: 'texto' | 'archivo' | 'imagen'
  eliminado: boolean
  creado_en: string
  leido_por: string[]
  sender?: { nombre_completo: string; foto_url: string | null }
}

export interface ChatChannel {
  id: string
  empresa_id: string
  nombre: string
  tipo: 'directo' | 'grupo' | 'anuncio'
  creado_por: string
  creado_en: string
  member_count?: number
  hasUnread?: boolean
}

export interface CompanyUser {
  id: string
  nombre_completo: string
  rol: string
  departamento_id: string | null
  foto_url: string | null
}

const LAST_SEEN_KEY = 'worktrack_chat_lastseen'

function loadLastSeen(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(LAST_SEEN_KEY) ?? '{}') } catch { return {} }
}
function saveLastSeen(map: Record<string, string>) {
  localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(map))
}

interface ChatStore {
  channels: ChatChannel[]
  activeChannelId: string | null
  messages: ChatMessage[]
  companyUsers: CompanyUser[]
  loadingChannels: boolean
  loadingMessages: boolean
  lastSeen: Record<string, string>

  fetchChannels: () => Promise<void>
  setActiveChannel: (id: string | null) => void
  fetchMessages: (channelId: string) => Promise<void>
  sendMessage: (channelId: string, content: string) => Promise<void>
  createChannel: (name: string, type: 'directo' | 'grupo' | 'anuncio', memberIds: string[]) => Promise<string>
  createDirectChannel: (otherUserId: string, otherName: string) => Promise<string>
  deleteChannel: (channelId: string) => Promise<void>
  addMember: (channelId: string, userId: string) => Promise<void>
  removeMember: (channelId: string, userId: string) => Promise<void>
  fetchCompanyUsers: () => Promise<void>
  appendRealtimeMessage: (msg: ChatMessage) => void
  markChannelRead: (channelId: string) => void
}

export const useChatStore = create<ChatStore>((set, get) => ({
  channels: [],
  activeChannelId: null,
  messages: [],
  companyUsers: [],
  loadingChannels: false,
  loadingMessages: false,
  lastSeen: loadLastSeen(),

  async fetchChannels() {
    set({ loadingChannels: true })

    // Select sin embed de miembros_canal para evitar problemas con RLS anidado
    const { data } = await supabase
      .from('canales_chat')
      .select('*')
      .order('creado_en', { ascending: true })

    if (!data) { set({ loadingChannels: false }); return }

    const channelIds = data.map((c) => c.id)
    const lastSeen = loadLastSeen()

    // Conteo de miembros y mensajes no leídos en paralelo
    const [memberRows] = await Promise.all([
      channelIds.length > 0
        ? supabase
            .from('miembros_canal')
            .select('canal_id')
            .in('canal_id', channelIds)
            .then(({ data: rows }) => rows ?? [])
        : Promise.resolve([] as { canal_id: string }[]),
    ])

    // Agrupar conteos de miembros por canal
    const memberCount: Record<string, number> = {}
    for (const row of memberRows) {
      memberCount[row.canal_id] = (memberCount[row.canal_id] ?? 0) + 1
    }

    // Verificar mensajes no leídos por canal
    const unreadMap: Record<string, boolean> = {}
    await Promise.all(
      channelIds.map(async (id) => {
        const since = lastSeen[id]
        if (!since) { unreadMap[id] = false; return }
        const { count } = await supabase
          .from('mensajes')
          .select('id', { count: 'exact', head: true })
          .eq('canal_id', id)
          .gt('creado_en', since)
        unreadMap[id] = (count ?? 0) > 0
      })
    )

    const channels: ChatChannel[] = data.map((c) => ({
      id: c.id,
      empresa_id: c.empresa_id,
      nombre: c.nombre,
      tipo: c.tipo,
      creado_por: c.creado_por,
      creado_en: c.creado_en,
      member_count: memberCount[c.id] ?? 0,
      hasUnread: unreadMap[c.id] ?? false,
    }))

    set({ channels, loadingChannels: false })
  },

  setActiveChannel(id) {
    set({ activeChannelId: id, messages: [] })
    if (id) {
      get().fetchMessages(id)
      get().markChannelRead(id)
    }
  },

  async fetchMessages(channelId) {
    set({ loadingMessages: true })
    const { data } = await supabase
      .from('mensajes')
      .select('*, sender:perfiles!enviado_por(nombre_completo, foto_url)')
      .eq('canal_id', channelId)
      .eq('eliminado', false)
      .order('creado_en', { ascending: true })
      .limit(100)

    set({ messages: (data ?? []) as ChatMessage[], loadingMessages: false })
  },

  async sendMessage(channelId, content) {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('No autenticado')

    const { error } = await supabase.from('mensajes').insert({
      canal_id: channelId,
      enviado_por: user.id,
      contenido: content.trim(),
      tipo: 'texto',
    })
    if (error) throw new Error(error.message)
  },

  async createChannel(nombre, tipo, memberIds) {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('No autenticado')

    const { data: profile } = await supabase
      .from('perfiles').select('empresa_id').eq('id', user.id).single()
    if (!profile) throw new Error('Perfil no encontrado')

    const { data: channel, error } = await supabase
      .from('canales_chat')
      .insert({ nombre, tipo, creado_por: user.id, empresa_id: profile.empresa_id })
      .select()
      .single()
    if (error) throw new Error(error.message)

    // Añadir creador como admin del canal
    const members = [
      { canal_id: channel.id, usuario_id: user.id, rol: 'admin' as const },
      ...memberIds
        .filter((id) => id !== user.id)
        .map((id) => ({ canal_id: channel.id, usuario_id: id, rol: 'member' as const })),
    ]
    await supabase.from('miembros_canal').insert(members)

    await get().fetchChannels()
    return channel.id
  },

  async createDirectChannel(otherUserId, otherName) {
    // Buscar DM existente via RPC (SECURITY DEFINER para ver membresías cruzadas)
    const { data: existingId } = await supabase
      .rpc('find_direct_channel', { other_user_id: otherUserId })
    if (existingId) return existingId as string

    // Crear nuevo canal directo con el nombre real del otro usuario
    return await get().createChannel(otherName, 'directo', [otherUserId])
  },

  async deleteChannel(channelId) {
    await supabase.from('canales_chat').delete().eq('id', channelId)
    set((s) => ({
      channels: s.channels.filter((c) => c.id !== channelId),
      activeChannelId: s.activeChannelId === channelId ? null : s.activeChannelId,
    }))
  },

  async addMember(channelId, userId) {
    const { error } = await supabase
      .from('miembros_canal')
      .insert({ canal_id: channelId, usuario_id: userId, rol: 'member' })
    if (error) throw new Error(error.message)
  },

  async removeMember(channelId, userId) {
    await supabase
      .from('miembros_canal')
      .delete()
      .eq('canal_id', channelId)
      .eq('usuario_id', userId)
  },

  async fetchCompanyUsers() {
    const { data } = await supabase
      .from('perfiles')
      .select('id, nombre_completo, rol, departamento_id, foto_url')
      .eq('activo', true)
      .order('nombre_completo')
    set({ companyUsers: (data ?? []) as CompanyUser[] })
  },

  appendRealtimeMessage(msg) {
    const { activeChannelId, messages } = get()
    if (msg.canal_id !== activeChannelId) {
      // Marcar canal como con mensajes no leídos
      set((s) => ({
        channels: s.channels.map((c) =>
          c.id === msg.canal_id ? { ...c, hasUnread: true } : c
        ),
      }))
      return
    }
    // Evitar duplicados
    if (messages.some((m) => m.id === msg.id)) return
    set({ messages: [...messages, msg] })
  },

  markChannelRead(channelId) {
    const now = new Date().toISOString()
    const updated = { ...loadLastSeen(), [channelId]: now }
    saveLastSeen(updated)
    set((s) => ({
      lastSeen: updated,
      channels: s.channels.map((c) =>
        c.id === channelId ? { ...c, hasUnread: false } : c
      ),
    }))
  },
}))
