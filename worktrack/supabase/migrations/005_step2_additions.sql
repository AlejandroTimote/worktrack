-- ============================================================
-- Migración 005: Índices y funciones helper para el módulo de fichaje
-- ============================================================
-- Añade índices de rendimiento, funciones RPC usadas por las Edge
-- Functions de check-in/check-out, y la vista estado_actual_empleados
-- que alimenta el dashboard en tiempo real del admin.
--
-- Contexto del módulo de fichaje:
--   - La Edge Function check-in llama a get_active_shift() para
--     saber si el empleado tiene turno asignado hoy.
--   - La Edge Function check-in llama a get_last_attendance() para
--     detectar fichajes duplicados y calcular velocidad imposible.
--   - El dashboard admin consulta estado_actual_empleados para mostrar
--     el estado de cada empleado (dentro/fuera, hora, fraude).
--
-- Conexiones:
--   - supabase/functions/check-in/index.ts   → usa get_active_shift, get_last_attendance
--   - supabase/functions/check-out/index.ts  → usa get_last_attendance
--   - src/pages/admin/AdminDashboard.tsx     → consulta estado_actual_empleados
--   - src/hooks/useRealtime.ts               → suscripción a registros_asistencia (Realtime)
-- ============================================================

-- Índice compuesto por empleado + tipo + timestamp DESC.
-- Optimiza la consulta "la última entrada de este empleado que no tiene salida".
-- Usado por get_last_attendance() y por la detección de duplicados en check-in.
CREATE INDEX IF NOT EXISTS idx_asistencia_empleado_tipo_ts
  ON registros_asistencia(empleado_id, tipo, timestamp_servidor DESC);

-- Índice compuesto empresa + fecha (ya existía en migración 001, se recrea con IF NOT EXISTS).
-- Cubierto por el dashboard admin: todos los fichajes de la empresa en un rango de fechas.
CREATE INDEX IF NOT EXISTS idx_asistencia_empresa_fecha
  ON registros_asistencia(empresa_id, timestamp_servidor DESC);

-- ============================================================
-- FUNCIÓN: get_active_shift(p_empleado_id, p_fecha)
-- Retorna el turno activo de un empleado para una fecha específica.
--
-- Lógica de selección:
--   - Busca en turnos_empleados las asignaciones vigentes en p_fecha
--     (vigente_desde <= p_fecha AND (vigente_hasta IS NULL OR vigente_hasta >= p_fecha)).
--   - De entre las vigentes, selecciona la más reciente (ORDER BY vigente_desde DESC LIMIT 1).
--   - Join con turnos para obtener los datos horarios.
--
-- Usada por la Edge Function check-in para:
--   1. Verificar si el empleado tiene turno hoy (si no lo tiene → error claro).
--   2. Comprobar si está dentro de la tolerancia horaria.
--   3. Incluir el nombre del turno en la respuesta (turno.nombre) para mostrar en la UI.
--
-- SECURITY DEFINER + SET search_path = public:
--   Ejecuta con permisos de postgres para saltarse RLS en turnos_empleados y turnos,
--   ya que la Edge Function usa service_role (que ignora RLS de todas formas).
--   SET search_path evita ataques de hijacking de esquema.
-- ============================================================
CREATE OR REPLACE FUNCTION get_active_shift(p_empleado_id UUID, p_fecha DATE)
RETURNS TABLE(
  turno_id           UUID,      -- ID del turno activo
  nombre_turno       TEXT,      -- Nombre descriptivo del turno
  hora_inicio        TIME,      -- Hora de inicio del turno (UTC)
  hora_fin           TIME,      -- Hora de fin del turno (UTC)
  tolerancia_minutos INTEGER,   -- Minutos de tolerancia para tardanza
  dias_semana        SMALLINT[] -- Array de días en que aplica (0=Dom...6=Sab)
)
LANGUAGE SQL STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id,
    t.nombre,
    t.hora_inicio,
    t.hora_fin,
    t.tolerancia_minutos,
    t.dias_semana
  FROM turnos_empleados te
  JOIN turnos t ON t.id = te.turno_id
  WHERE te.empleado_id = p_empleado_id
    AND te.vigente_desde <= p_fecha                         -- La asignación ya está vigente
    AND (te.vigente_hasta IS NULL OR te.vigente_hasta >= p_fecha) -- No ha expirado aún
  ORDER BY te.vigente_desde DESC   -- Si hay varias asignaciones, toma la más reciente
  LIMIT 1;
$$;

-- ============================================================
-- FUNCIÓN: get_last_attendance(p_empleado_id)
-- Retorna el fichaje más reciente de un empleado (entrada o salida).
--
-- Usada por la Edge Function check-in para:
--   1. DETECCIÓN DE DUPLICADOS: si el último tipo es 'entrada' → error "ya fichaste entrada".
--   2. VELOCIDAD IMPOSIBLE: si el último tipo es 'salida' con coordenadas lejanas
--      hace muy poco tiempo, sube el puntuacion_fraude.
--      Ejemplo: última salida en Madrid hace 10 min, ahora en Barcelona → imposible.
--
-- Usada por la Edge Function check-out para:
--   1. Verificar que haya una entrada previa abierta antes de registrar la salida.
--   2. Calcular horas_trabajadas = (ahora - timestamp_servidor de la entrada).
--
-- Retorna solo los campos necesarios para evitar exposición de datos sensibles.
-- ============================================================
CREATE OR REPLACE FUNCTION get_last_attendance(p_empleado_id UUID)
RETURNS TABLE(
  id                 UUID,            -- ID del último fichaje
  tipo               tipo_asistencia, -- 'entrada' o 'salida'
  timestamp_servidor TIMESTAMPTZ,     -- Timestamp del servidor (fuente de verdad)
  latitud            DOUBLE PRECISION, -- Latitud GPS del último fichaje
  longitud           DOUBLE PRECISION  -- Longitud GPS del último fichaje
)
LANGUAGE SQL STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id, tipo, timestamp_servidor, latitud, longitud
  FROM registros_asistencia
  WHERE empleado_id = p_empleado_id
  ORDER BY timestamp_servidor DESC  -- El más reciente primero
  LIMIT 1;
$$;

-- ============================================================
-- VISTA: estado_actual_empleados
-- Muestra el último estado de cada empleado (el fichaje más reciente).
-- Usada por el dashboard admin/supervisor para ver en tiempo real
-- quién está dentro de la empresa, a qué hora llegó y si hay alertas.
--
-- DISTINCT ON (empleado_id) + ORDER BY empleado_id, timestamp_servidor DESC:
--   Es el patrón de PostgreSQL para "último registro por grupo".
--   Para cada empleado_id, selecciona la fila con timestamp_servidor más alto.
--
-- NOTA DE SEGURIDAD:
--   Esta vista es REEMPLAZADA en migración 006 con security_invoker = true
--   para que el RLS del caller se aplique. En esta migración inicial,
--   la vista puede que devuelva datos de otras empresas si el owner la ejecuta.
--   La migración 006 corrige esto.
-- ============================================================
CREATE OR REPLACE VIEW estado_actual_empleados AS
SELECT DISTINCT ON (ra.empleado_id)
  ra.empleado_id,                             -- ID del empleado
  p.empresa_id,                               -- Empresa (para filtrar con RLS)
  p.nombre_completo,                          -- Nombre completo del empleado
  p.departamento_id,                          -- Departamento del empleado
  ra.tipo              AS ultima_accion,       -- Último tipo de fichaje
  ra.timestamp_servidor AS ultima_accion_en,  -- Cuándo fue el último fichaje
  ra.dentro_zona,                             -- Si estaba dentro de la zona al fichar
  ra.puntuacion_fraude                        -- Puntuación de fraude del último fichaje
FROM registros_asistencia ra
JOIN perfiles p ON p.id = ra.empleado_id
ORDER BY ra.empleado_id, ra.timestamp_servidor DESC;  -- DISTINCT ON requiere ORDER BY con el mismo campo

-- Asignar ownership a postgres (preparación para security_invoker en migración 006)
ALTER VIEW estado_actual_empleados OWNER TO postgres;
