// Generado con: npx supabase gen types typescript --local > src/types/supabase.ts
// Actualizar cada vez que cambien las migraciones

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: {
      empresas: {
        Row: {
          id: string
          nombre: string
          configuracion: Json
          plan_suscripcion: string
          creado_en: string
          correo: string | null
          telefono: string | null
        }
        Insert: {
          id?: string
          nombre: string
          configuracion?: Json
          plan_suscripcion?: string
          creado_en?: string
          correo?: string | null
          telefono?: string | null
        }
        Update: {
          id?: string
          nombre?: string
          configuracion?: Json
          plan_suscripcion?: string
          creado_en?: string
          correo?: string | null
          telefono?: string | null
        }
      }
      perfiles: {
        Row: {
          id: string
          empresa_id: string
          nombre_completo: string
          rol: 'admin' | 'supervisor' | 'empleado'
          departamento_id: string | null
          foto_url: string | null
          activo: boolean
          huella_dispositivo: string | null
          es_super_admin: boolean
          creado_en: string
          telefono: string | null
          debe_cambiar_clave: boolean
          email: string | null
        }
        Insert: {
          id: string
          empresa_id: string
          nombre_completo: string
          rol: 'admin' | 'supervisor' | 'empleado'
          departamento_id?: string | null
          foto_url?: string | null
          activo?: boolean
          huella_dispositivo?: string | null
          es_super_admin?: boolean
          creado_en?: string
          telefono?: string | null
          debe_cambiar_clave?: boolean
          email?: string | null
        }
        Update: {
          id?: string
          empresa_id?: string
          nombre_completo?: string
          rol?: 'admin' | 'supervisor' | 'empleado'
          departamento_id?: string | null
          foto_url?: string | null
          activo?: boolean
          huella_dispositivo?: string | null
          es_super_admin?: boolean
          creado_en?: string
          telefono?: string | null
          debe_cambiar_clave?: boolean
          email?: string | null
        }
      }
      departamentos: {
        Row: {
          id: string
          empresa_id: string
          nombre: string
          supervisor_id: string | null
          creado_en: string
        }
        Insert: {
          id?: string
          empresa_id: string
          nombre: string
          supervisor_id?: string | null
          creado_en?: string
        }
        Update: {
          id?: string
          empresa_id?: string
          nombre?: string
          supervisor_id?: string | null
          creado_en?: string
        }
      }
      zonas_gps: {
        Row: {
          id: string
          empresa_id: string
          nombre: string
          latitud: number
          longitud: number
          radio_metros: number
          activo: boolean
          creado_en: string
        }
        Insert: {
          id?: string
          empresa_id: string
          nombre: string
          latitud: number
          longitud: number
          radio_metros: number
          activo?: boolean
          creado_en?: string
        }
        Update: {
          id?: string
          empresa_id?: string
          nombre?: string
          latitud?: number
          longitud?: number
          radio_metros?: number
          activo?: boolean
          creado_en?: string
        }
      }
      registros_asistencia: {
        Row: {
          id: string
          empleado_id: string
          empresa_id: string
          tipo: 'entrada' | 'salida'
          timestamp_servidor: string
          timestamp_cliente: string | null
          latitud: number | null
          longitud: number | null
          precision_metros: number | null
          zona_gps_id: string | null
          dentro_zona: boolean | null
          biometria_verificada: boolean
          direccion_ip: string | null
          id_dispositivo: string | null
          agente_usuario: string | null
          puntuacion_fraude: number
          notas: string | null
        }
        Insert: {
          id?: string
          empleado_id: string
          empresa_id: string
          tipo: 'entrada' | 'salida'
          timestamp_servidor?: string
          timestamp_cliente?: string | null
          latitud?: number | null
          longitud?: number | null
          precision_metros?: number | null
          zona_gps_id?: string | null
          dentro_zona?: boolean | null
          biometria_verificada?: boolean
          direccion_ip?: string | null
          id_dispositivo?: string | null
          agente_usuario?: string | null
          puntuacion_fraude?: number
          notas?: string | null
        }
        Update: never
      }
      correcciones_asistencia: {
        Row: {
          id: string
          registro_asistencia_id: string
          admin_id: string
          empresa_id: string
          motivo: string
          valores_anteriores: Json
          valores_nuevos: Json
          creado_en: string
        }
        Insert: {
          id?: string
          registro_asistencia_id: string
          admin_id: string
          empresa_id: string
          motivo: string
          valores_anteriores: Json
          valores_nuevos: Json
          creado_en?: string
        }
        Update: never
      }
      registros_actividad: {
        Row: {
          id: string
          empleado_id: string
          empresa_id: string
          descripcion: string
          inicio_en: string
          fin_en: string | null
          categoria: string | null
        }
        Insert: {
          id?: string
          empleado_id: string
          empresa_id: string
          descripcion: string
          inicio_en?: string
          fin_en?: string | null
          categoria?: string | null
        }
        Update: {
          id?: string
          empleado_id?: string
          empresa_id?: string
          descripcion?: string
          inicio_en?: string
          fin_en?: string | null
          categoria?: string | null
        }
      }
      canales_chat: {
        Row: {
          id: string
          empresa_id: string
          nombre: string
          tipo: 'directo' | 'grupo' | 'anuncio'
          creado_por: string
          creado_en: string
        }
        Insert: {
          id?: string
          empresa_id: string
          nombre: string
          tipo: 'directo' | 'grupo' | 'anuncio'
          creado_por: string
          creado_en?: string
        }
        Update: {
          id?: string
          empresa_id?: string
          nombre?: string
          tipo?: 'directo' | 'grupo' | 'anuncio'
          creado_por?: string
          creado_en?: string
        }
      }
      miembros_canal: {
        Row: {
          canal_id: string
          usuario_id: string
          rol: 'admin' | 'member'
          unido_en: string
        }
        Insert: {
          canal_id: string
          usuario_id: string
          rol?: 'admin' | 'member'
          unido_en?: string
        }
        Update: {
          canal_id?: string
          usuario_id?: string
          rol?: 'admin' | 'member'
          unido_en?: string
        }
      }
      mensajes: {
        Row: {
          id: string
          canal_id: string
          enviado_por: string
          contenido: string
          tipo: 'texto' | 'archivo' | 'imagen'
          eliminado: boolean
          creado_en: string
          leido_por: string[]
        }
        Insert: {
          id?: string
          canal_id: string
          enviado_por: string
          contenido: string
          tipo?: 'texto' | 'archivo' | 'imagen'
          eliminado?: boolean
          creado_en?: string
          leido_por?: string[]
        }
        Update: {
          id?: string
          canal_id?: string
          enviado_por?: string
          contenido?: string
          tipo?: 'texto' | 'archivo' | 'imagen'
          eliminado?: boolean
          creado_en?: string
          leido_por?: string[]
        }
      }
      turnos: {
        Row: {
          id: string
          empresa_id: string
          nombre: string
          hora_inicio: string
          hora_fin: string
          tolerancia_minutos: number
          dias_semana: number[]
        }
        Insert: {
          id?: string
          empresa_id: string
          nombre: string
          hora_inicio: string
          hora_fin: string
          tolerancia_minutos?: number
          dias_semana: number[]
        }
        Update: {
          id?: string
          empresa_id?: string
          nombre?: string
          hora_inicio?: string
          hora_fin?: string
          tolerancia_minutos?: number
          dias_semana?: number[]
        }
      }
      turnos_empleados: {
        Row: {
          empleado_id: string
          turno_id: string
          vigente_desde: string
          vigente_hasta: string | null
        }
        Insert: {
          empleado_id: string
          turno_id: string
          vigente_desde: string
          vigente_hasta?: string | null
        }
        Update: {
          empleado_id?: string
          turno_id?: string
          vigente_desde?: string
          vigente_hasta?: string | null
        }
      }
      registros_auditoria: {
        Row: {
          id: string
          usuario_id: string
          usuario_email: string
          accion: string
          entidad: string
          registro_id: string | null
          descripcion: string
          datos_anteriores: Json | null
          datos_nuevos: Json | null
          metadatos: Json
          creado_en: string
        }
        Insert: {
          id?: string
          usuario_id: string
          usuario_email: string
          accion: string
          entidad: string
          registro_id?: string | null
          descripcion: string
          datos_anteriores?: Json | null
          datos_nuevos?: Json | null
          metadatos?: Json
          creado_en?: string
        }
        Update: never
      }
      configuracion_roles: {
        Row: {
          id: string
          rol: string
          etiqueta: string
          descripcion: string | null
          color: string
          pantallas_json: Json
          creado_en: string
        }
        Insert: {
          id?: string
          rol: string
          etiqueta: string
          descripcion?: string | null
          color?: string
          pantallas_json?: Json
          creado_en?: string
        }
        Update: {
          id?: string
          rol?: string
          etiqueta?: string
          descripcion?: string | null
          color?: string
          pantallas_json?: Json
          creado_en?: string
        }
      }
      planes: {
        Row: {
          id: string
          nombre: string
          descripcion: string | null
          precio_mensual: number
          limite_empleados: number | null
          caracteristicas: string[]
          activo: boolean
          creado_en: string
        }
        Insert: {
          id?: string
          nombre: string
          descripcion?: string | null
          precio_mensual: number
          limite_empleados?: number | null
          caracteristicas?: string[]
          activo?: boolean
          creado_en?: string
        }
        Update: {
          id?: string
          nombre?: string
          descripcion?: string | null
          precio_mensual?: number
          limite_empleados?: number | null
          caracteristicas?: string[]
          activo?: boolean
          creado_en?: string
        }
      }
      eventos_suscripcion: {
        Row: {
          id: string
          empresa_id: string
          plan_anterior: string | null
          plan_nuevo: string
          cambiado_por: string | null
          notas: string | null
          creado_en: string
        }
        Insert: {
          id?: string
          empresa_id: string
          plan_anterior?: string | null
          plan_nuevo: string
          cambiado_por?: string | null
          notas?: string | null
          creado_en?: string
        }
        Update: never
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: {
      rol_usuario: 'admin' | 'supervisor' | 'empleado'
      tipo_asistencia: 'entrada' | 'salida'
      tipo_canal: 'directo' | 'grupo' | 'anuncio'
      tipo_mensaje: 'texto' | 'archivo' | 'imagen'
    }
  }
}
