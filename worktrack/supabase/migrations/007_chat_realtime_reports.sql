-- ============================================================
-- Migración 007: Realtime en chat + vista y función para reportes
-- ============================================================
-- Paso 5 del roadmap: habilita Supabase Realtime en las tablas de chat
--   para que los mensajes aparezcan en tiempo real sin polling.
-- Paso 7 del roadmap: crea la vista vista_reportes_asistencia y la función
--   get_hours_summary() que usa la página de reportes PDF.
--
-- Cambios en esta migración:
--   1. Realtime en mensajes y miembros_canal
--   2. Índices de rendimiento para chat
--   3. Vista vista_reportes_asistencia (security_invoker) para reportes
--   4. Función RPC get_hours_summary() para resumen de horas
--
-- Conexiones:
--   - src/stores/chatStore.ts             → suscripción Realtime a mensajes
--   - src/components/chat/MessageThread   → renderiza mensajes en tiempo real
--   - src/pages/admin/ReportsPage.tsx     → consulta vista_reportes_asistencia
--   - src/components/reports/AttendancePdf → usa datos de get_hours_summary()
-- ============================================================

-- ============================================================
-- REALTIME: tablas de chat
-- Misma configuración que en migración 006 para registros_asistencia.
-- REPLICA IDENTITY FULL: eventos incluyen todos los campos del registro
-- (necesario para que el frontend reciba el contenido del mensaje).
-- ============================================================

-- Habilitar Realtime en mensajes: cada nuevo mensaje llega al cliente instantáneamente.
-- chatStore.ts se suscribe a INSERT en mensajes filtrado por canal_id.
ALTER TABLE mensajes       REPLICA IDENTITY FULL;
ALTER TABLE miembros_canal REPLICA IDENTITY FULL;

ALTER PUBLICATION supabase_realtime ADD TABLE mensajes;
ALTER PUBLICATION supabase_realtime ADD TABLE miembros_canal;

-- ============================================================
-- ÍNDICES DE RENDIMIENTO PARA CHAT
-- ============================================================

-- Índice para paginación de mensajes por canal (mensajes más recientes primero).
-- Cubierto por la query principal de MessageThread: ORDER BY creado_en DESC LIMIT 50.
CREATE INDEX IF NOT EXISTS idx_mensajes_canal_creado
  ON mensajes (canal_id, creado_en DESC);

-- Índice para buscar todos los canales donde participa un usuario.
-- Cubierto por chatStore.fetchChannels(): WHERE usuario_id = auth.uid().
-- Evita un full scan de miembros_canal en empresas con muchos canales.
CREATE INDEX IF NOT EXISTS idx_miembros_canal_usuario
  ON miembros_canal (usuario_id, canal_id);

-- ============================================================
-- VISTA: vista_reportes_asistencia
-- Vista desnormalizada que une registros_asistencia con perfiles y departamentos
-- para generar reportes de asistencia sin necesidad de hacer JOINs
-- en el cliente.
--
-- WITH (security_invoker = true):
--   Aplica el RLS del usuario que consulta la vista.
--   Admin: ve todos los fichajes de su empresa.
--   Supervisor: ve solo los de su departamento (por RLS en registros_asistencia).
--   Empleado: ve solo los suyos propios.
--
-- La cláusula WHERE ra.empresa_id = empresa_id_auth() es una optimización:
--   Aunque RLS ya filtraría por empresa, añadir el filtro en la vista
--   permite al planner de PostgreSQL usar el índice idx_asistencia_empresa_fecha
--   directamente, sin depender de que el planner lo infiera del RLS.
--
-- Campos expuestos (solo los necesarios para reportes):
--   - Identificadores: id, empresa_id, empleado_id
--   - Datos de empleado: nombre_empleado, nombre_departamento
--   - Datos de fichaje: tipo, timestamp_servidor
--   - Anti-fraude: dentro_zona, biometria_verificada, puntuacion_fraude, razones_fraude
--   - Trazabilidad: id_dispositivo, latitud, longitud
-- ============================================================
CREATE OR REPLACE VIEW vista_reportes_asistencia
WITH (security_invoker = true) AS
SELECT
  ra.id,                                    -- ID único del fichaje
  ra.empresa_id,                            -- Empresa (para RLS y filtros)
  ra.empleado_id,                           -- ID del empleado
  p.nombre_completo   AS nombre_empleado,   -- Nombre completo del empleado
  d.nombre            AS nombre_departamento, -- Nombre del departamento (puede ser NULL si sin dpto)
  ra.tipo,                                  -- 'entrada' o 'salida'
  ra.timestamp_servidor,                    -- Hora del fichaje (fuente de verdad, UTC)
  ra.dentro_zona,                           -- ¿Estaba dentro de la zona GPS?
  ra.biometria_verificada,                  -- ¿Pasó autenticación biométrica?
  ra.puntuacion_fraude,                     -- Puntuación de fraude (0-100)
  ra.razones_fraude,                        -- Array de razones del fraude
  ra.id_dispositivo,                        -- Fingerprint del dispositivo
  ra.latitud,                               -- Latitud GPS del fichaje
  ra.longitud                               -- Longitud GPS del fichaje
FROM registros_asistencia ra
JOIN perfiles p ON p.id = ra.empleado_id
LEFT JOIN departamentos d ON d.id = p.departamento_id   -- LEFT JOIN: empleados sin departamento no quedan excluidos
WHERE ra.empresa_id = empresa_id_auth();                 -- Filtro de empresa (optimización + seguridad doble)

-- DROP previo necesario si la función existía con firma diferente
DROP FUNCTION IF EXISTS get_hours_summary(timestamptz, timestamptz) CASCADE;
DROP FUNCTION IF EXISTS get_hours_summary(uuid, date, date) CASCADE;

-- ============================================================
-- FUNCIÓN RPC: get_hours_summary(p_from, p_to)
-- Calcula el resumen de horas trabajadas por cada empleado
-- en el rango de fechas especificado.
--
-- Algoritmo:
--   Para cada par (entrada, salida) del mismo empleado,
--   calcula la diferencia en horas usando EXTRACT(EPOCH FROM ...) / 3600.
--   Usa LATERAL JOIN para encontrar la salida correspondiente a cada
--   entrada: la primera salida posterior a la entrada del mismo empleado.
--
-- Por qué LATERAL:
--   Permite correlacionar la subquery ra_out con la fila actual ra_in.
--   Equivale a "para esta entrada, busca la siguiente salida del mismo empleado".
--   Sin LATERAL, habría que usar una CTE más compleja.
--
-- SECURITY DEFINER:
--   Ejecuta con permisos de postgres para acceder a todos los registros.
--   La verificación de empresa se hace con empresa_id_auth() internamente,
--   lo que garantiza que el resultado siempre esté filtrado por la empresa
--   del usuario que llama la función, aunque tenga SECURITY DEFINER.
--
-- Retorna solo empleados (rol = 'empleado'), excluye admins y supervisores.
-- Un empleado sin ningún fichaje en el período aparece con total_dias=0, total_horas=0.
--
-- Llamada desde:
--   - ReportsPage.tsx: supabase.rpc('get_hours_summary', { p_from, p_to })
--   - AttendancePdf.tsx: recibe los datos ya cargados como prop
-- ============================================================
CREATE OR REPLACE FUNCTION get_hours_summary(
  p_from timestamptz,   -- Inicio del período de búsqueda (inclusivo)
  p_to   timestamptz    -- Fin del período de búsqueda (inclusivo)
)
RETURNS TABLE (
  empleado_id     uuid,    -- ID del empleado
  nombre_empleado text,    -- Nombre completo del empleado
  total_dias      bigint,  -- Número de días distintos con al menos una entrada
  total_horas     numeric  -- Total de horas trabajadas (redondeado a 2 decimales)
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id           AS empleado_id,
    p.nombre_completo AS nombre_empleado,

    -- total_dias: cuenta días calendario distintos en que el empleado hizo entrada
    COUNT(DISTINCT ra_in.timestamp_servidor::date) AS total_dias,

    -- total_horas: suma de horas entre cada par entrada / salida
    -- COALESCE(..., 0) maneja el caso de empleados sin salida (turno aún abierto)
    -- ROUND(..., 2) limita a 2 decimales (ej: 8.50 horas)
    ROUND(
      COALESCE(SUM(
        EXTRACT(EPOCH FROM (ra_out.timestamp_servidor - ra_in.timestamp_servidor)) / 3600
      ), 0)::numeric, 2
    ) AS total_horas

  FROM perfiles p

  -- JOIN con entradas del período (LEFT para incluir empleados sin fichajes)
  LEFT JOIN registros_asistencia ra_in ON (
    ra_in.empleado_id = p.id
    AND ra_in.tipo = 'entrada'
    AND ra_in.timestamp_servidor BETWEEN p_from AND p_to
    AND ra_in.empresa_id = empresa_id_auth()   -- Solo de la empresa del usuario actual
  )

  -- LATERAL JOIN: para cada entrada, busca la primera salida posterior del mismo empleado
  LEFT JOIN LATERAL (
    SELECT timestamp_servidor FROM registros_asistencia
    WHERE empleado_id = p.id
      AND tipo = 'salida'
      AND timestamp_servidor > ra_in.timestamp_servidor   -- Posterior a la entrada
      AND timestamp_servidor BETWEEN p_from AND p_to      -- Dentro del período
    ORDER BY timestamp_servidor   -- La más cercana temporalmente
    LIMIT 1
  ) ra_out ON true   -- ON true: el LATERAL siempre se evalúa para cada fila de ra_in

  WHERE p.empresa_id = empresa_id_auth()   -- Solo empleados de la empresa del caller
    AND p.rol = 'empleado'                 -- Excluir admins y supervisores del resumen

  GROUP BY p.id, p.nombre_completo
  ORDER BY p.nombre_completo;   -- Ordenar por nombre para la tabla del reporte PDF
$$;
