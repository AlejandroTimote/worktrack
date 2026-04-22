import type { Database } from './supabase'

export type Profile = Database['public']['Tables']['perfiles']['Row']
export type Company = Database['public']['Tables']['empresas']['Row']
export type UserRole = Database['public']['Enums']['rol_usuario']

export interface AuthUser {
  id: string
  email: string
  profile: Profile
}
