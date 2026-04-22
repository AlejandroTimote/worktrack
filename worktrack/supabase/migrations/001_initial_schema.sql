-- ============================================================
-- Migración 001: Esquema base de WorkTrack
-- ============================================================
-- Crea todas las tablas del sistema, tipos ENUM, índices y
-- restricciones de integridad referencial.
--
-- Orden de creación (respeta las FK):
--   1. Extensiones
--   2. ENUMs
--   3. empresas
--   4. departamentos (sin FK a perfiles aún)
--   5. perfiles (referencia empresas y departamentos)
--   6. FK diferida departamentos → perfiles
--   7. zonas_gps
--   8. registros_asistencia + correcciones_asistencia
--   9. registros_actividad
--   10. turnos + turnos_empleados
--   11. chat (canales_chat, miembros_canal, mensajes)
-- ============================================================

-- ============================================================
-- EXTENSIONES
-- uuid-ossp: genera UUIDs v4 con uuid_generate_v4()
-- pgcrypto:  funciones criptográficas (hashing, gen_random_bytes)
-- ============================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- ENUMS
-- ============================================================

-- Roles posibles de un usuario en su empresa.
-- Solo service_role (Edge Functions) puede asignar 'admin'.
CREATE TYPE rol_usuario AS ENUM ('admin', 'supervisor', 'empleado');

-- Tipo de fichaje: entrada o salida.
-- Cada entrada debe tener una salida posterior (validado en Edge Function).
CREATE TYPE tipo_asistencia AS ENUM ('entrada', 'salida');

-- Tipo de canal de chat:
--   directo:   conversación 1:1 entre dos usuarios
--   grupo:     grupo de varios miembros
--   anuncio:   solo admins pueden escribir; todos en la empresa pueden leer
CREATE TYPE tipo_canal AS ENUM ('directo', 'grupo', 'anuncio');

-- Tipo de contenido de un mensaje.
--   texto:   texto plano
--   archivo: adjunto (URL en Supabase Storage)
--   imagen:  imagen (URL en Supabase Storage)
CREATE TYPE tipo_mensaje AS ENUM ('texto', 'archivo', 'imagen');

-- ============================================================
-- TABLA: empresas
-- Unidad raíz del multi-tenant. Cada empresa es un tenant aislado.
-- Toda tabla relevante incluye empresa_id y las políticas RLS
-- filtran por él, garantizando que los datos de una empresa
-- nunca sean visibles para otra.
-- ============================================================
CREATE TABLE empresas (
  -- Identificador único de la empresa (UUID v4)
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Nombre comercial de la empresa (p.ej. "Acme S.A.")
  nombre            TEXT NOT NULL,

  -- Configuración libre de la empresa en formato JSON.
  -- Puede almacenar: logo_url, timezone, idioma, configuraciones de geofence globales, etc.
  -- El esquema del JSON NO está validado aquí; la validación es responsabilidad
  -- de la Edge Function o el frontend que lo escribe.
  configuracion     JSONB NOT NULL DEFAULT '{}',

  -- Plan de suscripción activo: 'free' | 'starter' | 'pro' | 'enterprise'
  -- Controla los límites de empleados, reportes y funciones premium.
  -- Modificado solo por super admin vía SubscriptionPage o Supabase Studio.
  plan_suscripcion  TEXT NOT NULL DEFAULT 'free',

  -- Marca de tiempo de creación de la empresa (inmutable por convención)
  creado_en         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLA: departamentos
-- Subunidades organizativas dentro de una empresa.
-- Un supervisor puede estar asignado a uno o más departamentos
-- (FK a perfiles; se añade después para romper la dependencia circular).
-- ============================================================
CREATE TABLE departamentos (
  -- Identificador único del departamento
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Empresa a la que pertenece. CASCADE: al borrar la empresa se borran los departamentos.
  empresa_id    UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Nombre del departamento (p.ej. "Ventas", "Producción", "IT")
  nombre        TEXT NOT NULL,

  -- ID del supervisor responsable de este departamento.
  -- FK circular: se añade con ALTER TABLE después de crear perfiles.
  -- SET NULL: si el supervisor es eliminado, el departamento queda sin supervisor asignado.
  supervisor_id UUID,

  -- Marca de tiempo de creación del departamento
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLA: perfiles
-- Extensión de auth.users de Supabase. Almacena datos de negocio
-- del usuario: empresa, rol, departamento, etc.
--
-- El ID coincide con auth.users.id; Supabase garantiza que
-- auth.uid() devuelve el mismo valor que perfiles.id.
-- CASCADE: al eliminar el usuario de auth, se borra su perfil.
--
-- Creada por el trigger handle_new_user() (migración 003)
-- inmediatamente tras cada INSERT en auth.users.
-- ============================================================
CREATE TABLE perfiles (
  -- Mismo UUID que auth.users.id — es la clave primaria y FK simultáneamente.
  id                  UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Empresa a la que pertenece el usuario. Nunca puede ser NULL.
  -- El usuario NO puede cambiar su propio empresa_id (protegido por RLS en migración 004).
  empresa_id          UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Nombre completo del usuario (visible en dashboard y reportes)
  nombre_completo     TEXT NOT NULL,

  -- Rol del usuario dentro de su empresa.
  -- admin:      gestión total de la empresa
  -- supervisor: gestión de su(s) departamento(s)
  -- empleado:   solo puede fichar y ver su propio historial
  -- El rol NO puede ser modificado por el propio usuario (protegido en migración 004).
  rol                 rol_usuario NOT NULL DEFAULT 'empleado',

  -- Departamento al que pertenece el usuario.
  -- NULL: empleados sin departamento asignado (aún no clasificados).
  -- SET NULL: si el departamento es eliminado, el empleado queda sin departamento.
  departamento_id     UUID REFERENCES departamentos(id) ON DELETE SET NULL,

  -- URL de la foto de perfil en Supabase Storage (puede ser NULL si no subió foto)
  foto_url            TEXT,

  -- Estado de la cuenta: false = cuenta deshabilitada por el admin.
  -- Las políticas RLS no filtran por activo; el frontend debe verificarlo.
  activo              BOOLEAN NOT NULL DEFAULT true,

  -- Huella del dispositivo del empleado (generada en el frontend con fingerprintjs).
  -- Si cambia de dispositivo y el admin no lo aprueba, sube el puntuacion_fraude.
  huella_dispositivo  TEXT,

  -- Marca de tiempo de creación del perfil (= momento de registro)
  creado_en           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- FK diferida: departamentos.supervisor_id → perfiles.id
-- Se añade aquí porque perfiles aún no existía cuando se creó departamentos.
-- SET NULL: si el supervisor es eliminado de perfiles, el campo queda en NULL.
ALTER TABLE departamentos
  ADD CONSTRAINT departamentos_supervisor_id_fkey
  FOREIGN KEY (supervisor_id) REFERENCES perfiles(id) ON DELETE SET NULL;

-- ============================================================
-- TABLA: zonas_gps
-- Zonas geográficas circulares configuradas por el admin.
-- Al hacer entrada, la Edge Function comprueba si las coordenadas
-- GPS del empleado caen dentro del radio de alguna zona activa
-- de su empresa. Si no → dentro_zona = false → sube puntuacion_fraude.
--
-- Las zonas son OPCIONALES: si la empresa no configura ninguna
-- o las desactiva, el sistema no penaliza el puntuacion_fraude por GPS.
-- ============================================================
CREATE TABLE zonas_gps (
  -- Identificador único de la zona
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Empresa propietaria de la zona
  empresa_id      UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Nombre descriptivo de la zona (p.ej. "Oficina Central", "Almacén Norte")
  nombre          TEXT NOT NULL,

  -- Latitud del centro del círculo en grados decimales (WGS84)
  latitud         DOUBLE PRECISION NOT NULL,

  -- Longitud del centro del círculo en grados decimales (WGS84)
  longitud        DOUBLE PRECISION NOT NULL,

  -- Radio del círculo en metros. Por defecto 100m (área de oficina típica).
  -- La Edge Function usa la fórmula de Haversine para calcular la distancia.
  radio_metros    INTEGER NOT NULL DEFAULT 100,

  -- Si false, la zona es ignorada en la validación de entrada.
  -- Útil para empresas con empleados remotos que no deben ser penalizados.
  activo          BOOLEAN NOT NULL DEFAULT true,

  -- Marca de tiempo de creación
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLA: registros_asistencia
-- TABLA CRÍTICA — INMUTABLE por diseño.
--
-- Registra cada fichaje (entrada / salida) del sistema.
-- Las políticas RLS (migración 002) permiten solo INSERT;
-- UPDATE y DELETE están bloqueados para todos los roles.
-- Toda corrección manual debe ir a correcciones_asistencia.
--
-- El puntuacion_fraude se calcula en la Edge Function check-in
-- sumando puntos por cada señal de fraude detectada:
--   +20  GPS fuera de zona
--   +25  velocidad imposible (fichó en otro lugar hace poco)
--   +15  dispositivo diferente al registrado
--   +10  desfase de reloj > 5 min entre client y server timestamp
--   +10  GPS con baja precisión (precision_metros > 500)
--   +20  VPN detectada por IP
-- ============================================================
CREATE TABLE registros_asistencia (
  -- Identificador único del fichaje
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Empleado que fichó. RESTRICT: no se puede eliminar el perfil si tiene fichajes.
  empleado_id         UUID NOT NULL REFERENCES perfiles(id) ON DELETE RESTRICT,

  -- Empresa del empleado (redundante con perfiles, pero necesaria para RLS sin JOIN).
  -- RESTRICT: no se puede eliminar la empresa si tiene fichajes.
  empresa_id          UUID NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,

  -- Tipo de fichaje: 'entrada' o 'salida'.
  -- La Edge Function valida que no haya dos entradas consecutivas sin salida.
  tipo                tipo_asistencia NOT NULL,

  -- FUENTE DE VERDAD del tiempo del fichaje.
  -- Generado por PostgreSQL en el servidor con DEFAULT now().
  -- El cliente NO puede enviarlo ni modificarlo.
  -- RLS bloquea cualquier UPDATE en registros_asistencia, por lo que este valor
  -- es inalterable una vez insertado (excepto por service_role con justificación
  -- registrada en correcciones_asistencia).
  timestamp_servidor  TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Timestamp enviado por el dispositivo del empleado.
  -- Se almacena para auditoría: si difiere >5 min del timestamp_servidor,
  -- sube el puntuacion_fraude (indica manipulación del reloj del dispositivo).
  timestamp_cliente   TIMESTAMPTZ,

  -- Latitud GPS del empleado al momento del fichaje (WGS84, grados decimales).
  -- NULL si el empleado no concedió permiso de GPS o el dispositivo no tiene GPS.
  latitud             DOUBLE PRECISION,

  -- Longitud GPS del empleado al momento del fichaje (WGS84, grados decimales).
  -- NULL en los mismos casos que latitud.
  longitud            DOUBLE PRECISION,

  -- Precisión del GPS en metros reportada por el dispositivo.
  -- Valores altos (>500m) indican GPS poco confiable → sube puntuacion_fraude.
  precision_metros    REAL,

  -- Zona más cercana en el momento del fichaje (puede ser NULL si no hay zonas).
  -- SET NULL: si la zona es eliminada, el historial conserva los demás datos.
  zona_gps_id         UUID REFERENCES zonas_gps(id) ON DELETE SET NULL,

  -- true: el empleado estaba dentro del radio de la zona al fichar.
  -- false: estaba fuera → sube puntuacion_fraude en +20.
  -- NULL: no hay zonas configuradas o GPS no disponible.
  dentro_zona         BOOLEAN,

  -- true: el empleado pasó la autenticación biométrica (huella/FaceID)
  -- antes de llamar a la Edge Function check-in.
  -- false: fichó sin biometría (posible en web sin Capacitor).
  biometria_verificada BOOLEAN NOT NULL DEFAULT false,

  -- Dirección IP pública del dispositivo al momento del fichaje.
  -- Tipo INET de PostgreSQL soporta IPv4 e IPv6.
  -- Usada para detectar VPN y trazabilidad de auditoría.
  direccion_ip        INET,

  -- Fingerprint del dispositivo generado por el frontend.
  -- Si difiere del huella_dispositivo registrado en perfiles → sube puntuacion_fraude.
  id_dispositivo      TEXT,

  -- User-Agent del navegador/app para trazabilidad adicional de auditoría.
  agente_usuario      TEXT,

  -- Puntuación de fraude calculada por la Edge Function (0–100).
  --   0–50:   normal
  --   51–70:  sospechoso → se notifica al admin
  --   71–100: fraude probable → se bloquea o marca para revisión
  -- CHECK garantiza que el valor siempre esté en rango.
  puntuacion_fraude   SMALLINT NOT NULL DEFAULT 0 CHECK (puntuacion_fraude BETWEEN 0 AND 100),

  -- Notas manuales del admin (añadidas via correcciones_asistencia, no directamente aquí).
  notas               TEXT
);

-- Índice compuesto empleado + fecha DESC:
-- Cubre consultas frecuentes como "el último fichaje de este empleado"
-- y "todos los fichajes de este empleado en el rango X–Y".
CREATE INDEX idx_asistencia_empleado_fecha
  ON registros_asistencia(empleado_id, timestamp_servidor DESC);

-- Índice compuesto empresa + fecha DESC:
-- Cubre el dashboard admin que muestra todos los fichajes de la empresa
-- ordenados cronológicamente de más reciente a más antiguo.
CREATE INDEX idx_asistencia_empresa_fecha
  ON registros_asistencia(empresa_id, timestamp_servidor DESC);

-- ============================================================
-- TABLA: correcciones_asistencia
-- Registro inmutable de correcciones manuales sobre fichajes.
-- Cuando un admin necesita modificar un registro_asistencia (imposible
-- por RLS), crea un registro aquí con los valores antes/después
-- y la justificación. La modificación real la hace service_role.
--
-- Propósito de auditoría: cualquier modificación queda rastreada
-- con quién, cuándo, por qué y qué cambió exactamente.
-- ============================================================
CREATE TABLE correcciones_asistencia (
  -- Identificador único de la corrección
  id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Fichaje que se está corrigiendo.
  -- RESTRICT: no se puede eliminar el fichaje si tiene correcciones registradas.
  registro_asistencia_id   UUID NOT NULL REFERENCES registros_asistencia(id) ON DELETE RESTRICT,

  -- Admin que realizó la corrección.
  -- RESTRICT: no se puede eliminar el perfil del admin si realizó correcciones.
  admin_id                 UUID NOT NULL REFERENCES perfiles(id) ON DELETE RESTRICT,

  -- Empresa (para RLS sin necesidad de JOIN con registros_asistencia).
  empresa_id               UUID NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,

  -- Motivo obligatorio de la corrección (p.ej. "Empleado olvidó fichar salida").
  -- No puede estar vacío; el frontend valida con Zod mínimo 10 caracteres.
  motivo                   TEXT NOT NULL,

  -- Snapshot de los valores anteriores a la corrección en formato JSON.
  -- Ejemplo: {"timestamp_servidor": "2024-01-15T09:00:00Z", "puntuacion_fraude": 80}
  valores_anteriores       JSONB NOT NULL,

  -- Snapshot de los valores posteriores a la corrección en formato JSON.
  -- Mismos campos que valores_anteriores con los valores actualizados.
  valores_nuevos           JSONB NOT NULL,

  -- Fecha y hora en que se registró la corrección (inmutable)
  creado_en                TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- TABLA: registros_actividad
-- Registro de actividades que realiza un empleado durante su jornada.
-- Permite al supervisor ver en qué tarea está cada miembro del equipo.
-- A diferencia de registros_asistencia, estos SÍ pueden editarse
-- (fin_en se actualiza cuando el empleado termina la actividad).
-- ============================================================
CREATE TABLE registros_actividad (
  -- Identificador único de la actividad
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Empleado que registra la actividad.
  -- CASCADE: si el empleado es eliminado, se eliminan sus actividades.
  empleado_id  UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,

  -- Empresa (para RLS sin JOIN). CASCADE igual que empleado_id.
  empresa_id   UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Descripción libre de la actividad (p.ej. "Reunión con cliente Acme").
  descripcion  TEXT NOT NULL,

  -- Inicio de la actividad (generado en servidor al crear el registro).
  inicio_en    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Fin de la actividad. NULL = actividad en curso.
  -- El empleado actualiza este campo cuando termina la tarea.
  fin_en       TIMESTAMPTZ,

  -- Categoría opcional para clasificar actividades (p.ej. "Reunión", "Producción").
  -- Sin ENUM para permitir categorías personalizadas por empresa.
  categoria    TEXT
);

-- ============================================================
-- TABLA: turnos
-- Define los turnos horarios de la empresa.
-- Un turno tiene un horario de inicio, fin, tolerancia en minutos
-- y los días de la semana en que aplica.
--
-- Cada empleado puede tener un turno asignado con vigencia
-- (vigente_desde / vigente_hasta) en turnos_empleados.
-- ============================================================
CREATE TABLE turnos (
  -- Identificador único del turno
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Empresa que define el turno.
  -- CASCADE: al eliminar la empresa se eliminan sus turnos.
  empresa_id          UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Nombre descriptivo del turno (p.ej. "Turno Mañana", "Turno Noche")
  nombre              TEXT NOT NULL,

  -- Hora de inicio del turno (sin fecha, en zona UTC)
  hora_inicio         TIME NOT NULL,

  -- Hora de fin del turno (sin fecha, en zona UTC).
  -- Si hora_fin < hora_inicio, el turno cruza medianoche.
  hora_fin            TIME NOT NULL,

  -- Minutos de tolerancia para marcar tardanza.
  -- Si el empleado ficha más tarde de hora_inicio + tolerancia_minutos → se marca tardanza.
  -- Por defecto 10 minutos.
  tolerancia_minutos  INTEGER NOT NULL DEFAULT 10,

  -- Array de días en que aplica el turno.
  -- Convención: 0=Domingo, 1=Lunes, 2=Martes, ..., 6=Sábado.
  -- Ejemplo: {1,2,3,4,5} = Lunes a Viernes.
  dias_semana         SMALLINT[] NOT NULL
);

-- ============================================================
-- TABLA: turnos_empleados
-- Asignación de turno a empleado con vigencia temporal.
-- Un empleado puede cambiar de turno a lo largo del tiempo;
-- cada cambio genera una nueva fila con vigente_desde actualizado.
--
-- PK compuesta (empleado_id, turno_id, vigente_desde) permite
-- múltiples turnos históricos para el mismo empleado.
-- ============================================================
CREATE TABLE turnos_empleados (
  -- Empleado al que se asigna el turno
  empleado_id    UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,

  -- Turno asignado
  turno_id       UUID NOT NULL REFERENCES turnos(id) ON DELETE CASCADE,

  -- Fecha desde la que aplica esta asignación
  vigente_desde  DATE NOT NULL,

  -- Fecha hasta la que aplica esta asignación.
  -- NULL = vigente indefinidamente (turno actual del empleado).
  vigente_hasta  DATE,

  -- PK compuesta: permite múltiples historial de turnos para el mismo empleado
  PRIMARY KEY (empleado_id, turno_id, vigente_desde)
);

-- ============================================================
-- TABLAS DE CHAT
-- Sistema de mensajería interna por empresa.
-- Canales → Miembros → Mensajes.
-- RLS (migración 002) garantiza que un usuario solo vea
-- los canales de los que es miembro y solo los mensajes de esos canales.
-- ============================================================

-- TABLA: canales_chat
-- Canales de conversación. Pueden ser directos (1:1), grupales o de anuncio.
CREATE TABLE canales_chat (
  -- Identificador único del canal
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Empresa propietaria del canal. Garantiza aislamiento multi-tenant.
  empresa_id  UUID NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Nombre visible del canal (p.ej. "#general", "Timo ↔ Ana").
  -- Para canales directos, el frontend lo genera como "<nombre1> ↔ <nombre2>".
  nombre      TEXT NOT NULL,

  -- Tipo de canal:
  --   directo: canal 1:1 entre dos usuarios
  --   grupo:   canal abierto a múltiples miembros
  --   anuncio: solo admins escriben; todos los miembros reciben
  tipo        tipo_canal NOT NULL DEFAULT 'grupo',

  -- Usuario que creó el canal. RESTRICT: no se puede eliminar su perfil
  -- si creó canales (para mantener trazabilidad).
  creado_por  UUID NOT NULL REFERENCES perfiles(id) ON DELETE RESTRICT,

  -- Marca de tiempo de creación del canal
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- TABLA: miembros_canal
-- Relación N:N entre canales y usuarios con rol dentro del canal.
-- PK compuesta (canal_id, usuario_id) evita duplicados.
CREATE TABLE miembros_canal (
  -- Canal al que pertenece el miembro
  canal_id    UUID NOT NULL REFERENCES canales_chat(id) ON DELETE CASCADE,

  -- Usuario miembro del canal
  usuario_id  UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,

  -- Rol del usuario en el canal:
  --   admin:  puede añadir/eliminar miembros y cambiar nombre del canal
  --   member: solo puede leer y escribir mensajes
  rol         TEXT NOT NULL DEFAULT 'member' CHECK (rol IN ('admin', 'member')),

  -- Fecha y hora en que el usuario se unió al canal
  unido_en    TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- PK compuesta: un usuario solo puede ser miembro de un canal una vez
  PRIMARY KEY (canal_id, usuario_id)
);

-- TABLA: mensajes
-- Mensajes dentro de un canal. Soporte de texto, archivos e imágenes.
-- El borrado es SOFT DELETE (eliminado = true) para mantener el hilo coherente.
CREATE TABLE mensajes (
  -- Identificador único del mensaje
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Canal donde se publicó el mensaje
  canal_id    UUID NOT NULL REFERENCES canales_chat(id) ON DELETE CASCADE,

  -- Autor del mensaje. RESTRICT: no se puede eliminar el perfil si envió mensajes.
  enviado_por UUID NOT NULL REFERENCES perfiles(id) ON DELETE RESTRICT,

  -- Contenido del mensaje.
  -- Para tipo='archivo' o 'imagen': contiene la URL de Supabase Storage.
  -- Para tipo='texto':              contiene el texto plano del mensaje.
  contenido   TEXT NOT NULL,

  -- Tipo de contenido: 'texto', 'archivo' o 'imagen'
  tipo        tipo_mensaje NOT NULL DEFAULT 'texto',

  -- true: el mensaje fue eliminado (soft delete).
  -- El frontend muestra "Mensaje eliminado" en lugar del contenido real.
  eliminado   BOOLEAN NOT NULL DEFAULT false,

  -- Marca de tiempo de envío del mensaje
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Array de UUIDs de usuarios que han leído el mensaje.
  -- Se actualiza con un APPEND cuando un miembro marca el canal como leído.
  -- El frontend lo usa para mostrar indicadores de lectura.
  leido_por   UUID[] NOT NULL DEFAULT '{}'
);

-- Índice para paginación de mensajes por canal (más recientes primero).
-- Cubierto por la consulta principal del chat: ORDER BY creado_en DESC.
CREATE INDEX idx_mensajes_canal_fecha ON mensajes(canal_id, creado_en DESC);
