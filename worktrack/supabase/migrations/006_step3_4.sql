-- ============================================================
-- Migración 006: Anti-fraude completo + Realtime para dashboard
-- ============================================================
-- Paso 3 del roadmap: añade la infraestructura de anti-fraude completa.
-- Paso 4 del roadmap: habilita Supabase Realtime para el dashboard.
--
-- Cambios en esta migración:
--   1. Fix de seguridad: estado_actual_empleados con security_invoker
--   2. Nueva columna razones_fraude en registros_asistencia
--   3. Tabla control_intentos + función check_and_record_rate_limit()
--   4. Habilitar Realtime en registros_asistencia y perfiles
--   5. Índice parcial para consultas de fichajes sospechosos
--
-- Conexiones:
--   - supabase/functions/check-in/index.ts  → usa check_and_record_rate_limit(),
--                                             escribe razones_fraude junto con puntuacion_fraude
--   - src/hooks/useRealtime.ts              → suscribe a registros_asistencia con Realtime
--   - src/components/admin/LiveFeed.tsx     → consume eventos de useRealtime
--   - src/pages/admin/AdminDashboard.tsx    → consulta estado_actual_empleados
-- ============================================================

-- ============================================================
-- FIX: estado_actual_empleados con SECURITY INVOKER
-- Motivo del cambio:
--   La versión anterior de la vista ejecutaba las queries subyacentes
--   con permisos del owner (postgres), saltándose el RLS de las tablas.
--   Esto significa que un admin de empresa A podría ver el estado de
--   empleados de empresa B si encontraba la forma de consultar la vista
--   directamente.
--
-- WITH (security_invoker = true):
--   La vista se ejecuta con los permisos del usuario que la consulta,
--   aplicando todas las políticas RLS activas del caller.
--   Resultado: admin de empresa A solo ve sus propios empleados.
-- ============================================================
DROP VIEW IF EXISTS estado_actual_empleados;

CREATE OR REPLACE VIEW estado_actual_empleados
WITH (security_invoker = true)
AS
SELECT DISTINCT ON (ra.empleado_id)
  ra.empleado_id,                              -- ID del empleado
  p.empresa_id,                                -- Empresa (filtrada por RLS del caller)
  p.nombre_completo,                           -- Nombre visible en el dashboard
  p.departamento_id,                           -- Departamento para agrupar en la UI
  ra.tipo              AS ultima_accion,        -- 'entrada' o 'salida'
  ra.timestamp_servidor AS ultima_accion_en,   -- Hora exacta del último fichaje (fuente de verdad)
  ra.dentro_zona,                              -- true = dentro de la zona GPS configurada
  ra.puntuacion_fraude                         -- 0-100; valores >50 se resaltan en rojo en la UI
FROM registros_asistencia ra
JOIN perfiles p ON p.id = ra.empleado_id
ORDER BY ra.empleado_id, ra.timestamp_servidor DESC;

-- ============================================================
-- NUEVA COLUMNA: registros_asistencia.razones_fraude
-- Array de strings con las razones que explican el puntuacion_fraude.
-- La Edge Function check-in llena este array con mensajes legibles
-- para que el admin entienda por qué se marcó un fichaje.
--
-- Ejemplos de razones:
--   'GPS fuera del área de trabajo configurada'
--   'Dispositivo diferente al registrado por el empleado'
--   'Velocidad imposible: 980 km/h desde la última salida'
--   'Desfase de reloj del dispositivo: +8 minutos'
--   'GPS con baja precisión: 650 metros'
--   'IP asociada a VPN detectada'
--
-- IF NOT EXISTS: permite re-ejecutar esta migración sin error.
-- DEFAULT '{}': array vacío (sin razones = fichaje normal).
-- ============================================================
ALTER TABLE registros_asistencia
  ADD COLUMN IF NOT EXISTS razones_fraude TEXT[] NOT NULL DEFAULT '{}';

-- ============================================================
-- TABLA: control_intentos
-- Registra los intentos de acciones sensibles por usuario y por IP.
-- Evita que un empleado pueda hacer múltiples entradas en un minuto
-- o que un atacante haga fuerza bruta en las Edge Functions.
--
-- Diseño intencional:
--   - Solo INSERT, no UPDATE: cada intento es un registro nuevo.
--   - La función check_and_record_rate_limit() hace el COUNT y el INSERT
--     en una sola llamada atómica.
--   - Limpieza automática: cleanup_rate_limits() borra entradas > 1 hora
--     con probabilidad 1% en cada intento (limpieza probabilística,
--     no bloquea el flujo normal).
--
-- La tabla crece rápido en producción; el índice parcial y la limpieza
-- probabilística la mantienen manejable sin un cron job extra.
-- ============================================================
CREATE TABLE IF NOT EXISTS control_intentos (
  -- Identificador único del intento
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Clave de identificación del actor. Formato:
  --   'user:{uuid}'  para limitar por usuario autenticado
  --   'ip:{address}' para limitar por dirección IP (sin autenticar)
  clave       TEXT NOT NULL,

  -- Acción que se está limitando. Valores usados:
  --   'entrada'  → max 1 intento por minuto por usuario
  --   'salida'   → max 1 intento por minuto por usuario
  --   'invite'   → max 5 invitaciones por hora por admin
  accion      TEXT NOT NULL,

  -- Timestamp del intento (generado en servidor)
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índice compuesto (clave, accion, creado_en DESC):
-- Optimiza la query COUNT dentro de check_and_record_rate_limit():
--   WHERE clave = $1 AND accion = $2 AND creado_en > NOW() - INTERVAL
CREATE INDEX IF NOT EXISTS idx_control_intentos_clave_accion_ts
  ON control_intentos(clave, accion, creado_en DESC);

-- Función de limpieza periódica: elimina entradas más antiguas de 1 hora.
-- Llamada con 1% de probabilidad desde check_and_record_rate_limit() para
-- no necesitar un cron job externo. La probabilidad baja minimiza el impacto
-- en latencia de los requests normales.
CREATE OR REPLACE FUNCTION cleanup_rate_limits() RETURNS void
LANGUAGE SQL SECURITY DEFINER AS $$
  DELETE FROM control_intentos WHERE creado_en < NOW() - INTERVAL '1 hour';
$$;

-- RLS habilitado para control_intentos: ninguna política permite acceso a usuarios normales.
-- Solo las Edge Functions (que usan service_role y bypassean RLS) acceden a esta tabla.
ALTER TABLE control_intentos ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- FUNCIÓN: check_and_record_rate_limit(clave, accion, max, window_minutes)
-- Verifica si el actor ha superado el límite de intentos y, si no,
-- registra el intento actual.
--
-- Parámetros:
--   p_key:    identificador del actor ('user:{id}' o 'ip:{addr}')
--   p_action: nombre de la acción a limitar
--   p_max:    número máximo de intentos permitidos en la ventana
--   p_window: tamaño de la ventana de tiempo en minutos
--
-- Retorna:
--   TRUE  → el intento está permitido (no supera el límite)
--   FALSE → el intento está bloqueado (límite superado)
--
-- Atomicidad:
--   El COUNT y el INSERT se hacen en la misma función con SECURITY DEFINER.
--   En condiciones de alta concurrencia podría haber una pequeña race condition
--   (dos requests leen v_count < p_max y ambos insertan), pero para el caso
--   de un solo usuario haciendo entrada, esto no es un problema en la práctica.
--
-- Conexión:
--   - supabase/functions/check-in/index.ts  → llama con ('user:{id}', 'entrada', 1, 1)
--   - supabase/functions/check-out/index.ts → llama con ('user:{id}', 'salida', 1, 1)
-- ============================================================
CREATE OR REPLACE FUNCTION check_and_record_rate_limit(
  p_key       TEXT,
  p_action    TEXT,
  p_max       INTEGER DEFAULT 10,   -- Por defecto: 10 intentos máximo
  p_window    INTEGER DEFAULT 60    -- En una ventana de 60 minutos
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  -- Contar cuántos intentos ha habido en la ventana temporal reciente
  SELECT COUNT(*) INTO v_count
  FROM control_intentos
  WHERE clave = p_key
    AND accion = p_action
    AND creado_en > NOW() - (p_window || ' minutes')::INTERVAL;

  -- Si supera el límite, retornar FALSE sin registrar el intento
  IF v_count >= p_max THEN
    RETURN FALSE;
  END IF;

  -- Registrar este intento en la tabla
  INSERT INTO control_intentos(clave, accion) VALUES (p_key, p_action);

  -- Limpieza probabilística: 1% de las veces limpiar registros viejos.
  -- random() devuelve un número entre 0 y 1.
  -- Esto mantiene la tabla pequeña sin un cron job externo.
  IF random() < 0.01 THEN
    PERFORM cleanup_rate_limits();
  END IF;

  RETURN TRUE;
END;
$$;

-- ============================================================
-- REALTIME: habilitar publicación de cambios en tiempo real
-- Supabase Realtime usa la replicación lógica de PostgreSQL.
-- ALTER TABLE ... REPLICA IDENTITY FULL: incluye todos los campos
-- en los eventos de UPDATE y DELETE (por defecto solo incluye la PK).
-- Necesario para que el frontend reciba los datos completos del registro.
--
-- ALTER PUBLICATION supabase_realtime ADD TABLE ...: añade la tabla
-- a la publicación de Supabase para que los cambios se transmitan
-- a los clientes suscritos vía WebSocket.
--
-- IMPORTANTE: Supabase Realtime respeta RLS. Los clientes solo reciben
-- eventos de filas que pueden ver según sus políticas RLS activas.
-- ============================================================

-- Habilitar Realtime en registros_asistencia para el dashboard en tiempo real.
-- El hook useRealtime.ts en el frontend se suscribe a INSERT en esta tabla
-- filtrado por empresa_id para actualizar LiveFeed y el estado de empleados.
ALTER TABLE registros_asistencia REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE registros_asistencia;

-- Habilitar Realtime en perfiles para que el dashboard pueda
-- obtener el nombre del empleado cuando llega un nuevo fichaje
-- (los eventos de registros_asistencia no incluyen datos de perfiles sin JOIN).
ALTER TABLE perfiles REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE perfiles;

-- ============================================================
-- ÍNDICE PARCIAL: fichajes con fraude alto
-- Índice específico para consultas del tipo:
--   "Muéstrame todos los fichajes sospechosos de mi empresa"
-- WHERE puntuacion_fraude > 50 hace el índice parcial (solo indexa las filas relevantes),
-- lo que lo hace mucho más pequeño y eficiente que un índice completo.
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_asistencia_fraude_empresa
  ON registros_asistencia(empresa_id, puntuacion_fraude DESC, timestamp_servidor DESC)
  WHERE puntuacion_fraude > 50;
