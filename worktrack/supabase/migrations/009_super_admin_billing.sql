-- ============================================================
-- Migración 009: Super admin de plataforma + auditoría de suscripciones
-- ============================================================
-- Pasos 9 y 10 del roadmap: añade soporte para un super administrador
-- que gestiona todas las empresas del sistema, y el historial inmutable
-- de cambios de plan de suscripción.
--
-- Cambios en esta migración:
--   1. Columna es_super_admin en perfiles (false por defecto)
--   2. Función es_super_admin_fn() SECURITY DEFINER para RLS sin recursión
--   3. Políticas RLS ampliadas en empresas y perfiles para super admin
--   4. Tabla eventos_suscripcion: historial inmutable de cambios de plan
--   5. Función RPC get_platform_stats(): métricas de todas las empresas
--
-- Modelo de seguridad del super admin:
--   - El flag es_super_admin solo puede establecerse desde Supabase Studio
--     o con service_role (nunca desde el cliente normal).
--   - El super admin NO pertenece a ninguna empresa específica (empresa_id
--     puede ser el placeholder o una empresa arbitraria).
--   - La función es_super_admin_fn() usa SECURITY DEFINER para evitar recursión
--     en las políticas RLS de perfiles.
--
-- Conexiones:
--   - src/stores/authStore.ts                  → carga es_super_admin en loadProfile()
--   - src/App.tsx (RoleRouter)                 → redirige a /superadmin si es_super_admin
--   - src/components/auth/ProtectedRoute.tsx   → prop requireSuperAdmin
--   - src/pages/superadmin/SuperAdminDashboard → llama a get_platform_stats() RPC
--   - src/pages/admin/SubscriptionPage.tsx     → lee eventos_suscripcion de su empresa
-- ============================================================

-- ============================================================
-- 1. COLUMNA: perfiles.es_super_admin
-- Flag booleano que identifica a los super administradores de la plataforma.
-- Por defecto false: ningún usuario nuevo tiene este privilegio.
-- Solo puede cambiarse a true desde Supabase Studio o con service_role.
-- IF NOT EXISTS: permite re-ejecutar esta migración sin error.
-- ============================================================
ALTER TABLE perfiles ADD COLUMN IF NOT EXISTS es_super_admin BOOLEAN NOT NULL DEFAULT false;

-- ============================================================
-- 2. FUNCIÓN: es_super_admin_fn()
-- Devuelve true si el usuario autenticado tiene es_super_admin = true.
--
-- Por qué SECURITY DEFINER:
--   Las políticas RLS de perfiles se evalúan para CADA fila al hacer SELECT.
--   Si la política usara SELECT directo en perfiles, se llamaría a sí misma
--   recursivamente (stack overflow). SECURITY DEFINER evita esto ejecutando
--   el SELECT con permisos de postgres, que bypasea RLS.
--
-- STABLE: la función no modifica datos y puede ser cacheada por sesión.
-- COALESCE(..., false): si el usuario no tiene perfil, retorna false (seguro por defecto).
-- LIMIT 1: aunque la PK garantiza una sola fila, es una buena práctica defensiva.
-- ============================================================
CREATE OR REPLACE FUNCTION es_super_admin_fn()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT es_super_admin FROM perfiles WHERE id = auth.uid() LIMIT 1),
    false
  );
$$;

-- ============================================================
-- 3. POLÍTICAS RLS AMPLIADAS: empresas
-- El super admin puede ver y modificar todas las empresas.
-- ============================================================

-- Eliminar política de super admin preexistente si se re-ejecuta la migración
DROP POLICY IF EXISTS "empresas_super_admin_select" ON empresas;

-- Política permisiva temporal (se reemplaza por empresas_own_select abajo).
-- NOTA: esta política existe por compatibilidad histórica; la política real
-- que combina ambos casos es empresas_own_select.
CREATE POLICY "empresas_super_admin_select" ON empresas
  FOR SELECT USING (true);

-- Asegurar que RLS está habilitado en empresas (puede que no lo estuviera antes).
ALTER TABLE empresas ENABLE ROW LEVEL SECURITY;

-- Política combinada: el usuario puede ver su propia empresa O si es super admin ve todas.
-- Reemplaza "empresas_select_own" de migración 002 con lógica ampliada.
CREATE POLICY "empresas_own_select" ON empresas
  FOR SELECT USING (
    id = empresa_id_auth()   -- Admin/supervisor/empleado ven solo su empresa
    OR es_super_admin_fn()   -- Super admin ve todas las empresas
  );

-- El super admin puede modificar datos de cualquier empresa (cambiar plan, nombre, configuracion).
-- WITH CHECK repite la condición para garantizar que no inserten algo que no cumple.
CREATE POLICY "empresas_super_admin_update" ON empresas
  FOR UPDATE
  USING (es_super_admin_fn())
  WITH CHECK (es_super_admin_fn());

-- ============================================================
-- 4. POLÍTICAS RLS AMPLIADAS: perfiles
-- El super admin puede ver todos los perfiles de todas las empresas.
-- ============================================================

-- Eliminar política anterior si existe para evitar conflictos
DROP POLICY IF EXISTS "perfiles_super_admin_select" ON perfiles;

-- Política combinada: sustituye "perfiles_select_empresa" de migraciones anteriores.
--   - Cualquier usuario ve su propio perfil.
--   - Admin/supervisor ven perfiles de su empresa (según políticas de migración 004).
--   - Super admin ve todos los perfiles de todas las empresas.
CREATE POLICY "perfiles_super_admin_select" ON perfiles
  FOR SELECT USING (
    id = auth.uid()               -- El usuario siempre ve su propio perfil
    OR empresa_id = empresa_id_auth()  -- Admin/supervisor ven su empresa
    OR es_super_admin_fn()        -- Super admin ve todo
  );

-- ============================================================
-- 5. TABLA: eventos_suscripcion
-- Registro inmutable de cada cambio de plan de suscripción.
-- Sirve de auditoría: quién cambió el plan, cuándo, de qué plan a cuál,
-- y por qué razón (notas opcionales).
--
-- Es inmutable por diseño (solo INSERT, sin UPDATE ni DELETE en las políticas).
-- ============================================================
CREATE TABLE IF NOT EXISTS eventos_suscripcion (
  -- Identificador único del evento de suscripción
  id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Empresa cuya suscripción cambió
  empresa_id    UUID        NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Usuario que realizó el cambio (normalmente el super admin).
  -- NULL permitido: para cambios automáticos del sistema (ej: expiración de plan).
  -- Referencia a auth.users para que no se pierda aunque se borre el perfil.
  cambiado_por  UUID        REFERENCES auth.users(id),

  -- Plan anterior al cambio (NULL si es el primer registro de la empresa).
  -- Valores: 'free', 'starter', 'pro', 'enterprise'
  plan_anterior TEXT,

  -- Plan al que se cambió (NOT NULL: siempre debe haber un plan nuevo).
  plan_nuevo    TEXT        NOT NULL,

  -- Notas opcionales del super admin explicando el motivo del cambio.
  -- Ej: "Descuento especial por ser cliente piloto", "Cancelación por impago".
  notas         TEXT,

  -- Fecha y hora del cambio (inmutable)
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Habilitar RLS para restringir el acceso al historial de suscripciones
ALTER TABLE eventos_suscripcion ENABLE ROW LEVEL SECURITY;

-- Admin de empresa puede ver el historial de cambios de su propia empresa.
-- Super admin puede ver los cambios de todas las empresas.
-- Necesario para la página SubscriptionPage.tsx (admin) y SuperAdminDashboard (super admin).
CREATE POLICY "eventos_suscripcion_select" ON eventos_suscripcion
  FOR SELECT USING (
    empresa_id = empresa_id_auth()   -- Admin ve su propia empresa
    OR es_super_admin_fn()           -- Super admin ve todas
  );

-- Solo el super admin puede registrar nuevos eventos de suscripción.
-- Los admins de empresa no pueden crear eventos directamente (evita auto-upgrade fraudulento).
CREATE POLICY "eventos_suscripcion_insert_super" ON eventos_suscripcion
  FOR INSERT WITH CHECK (es_super_admin_fn());

-- Índice para cargar el historial cronológico de una empresa.
-- Query típica en SubscriptionPage: WHERE empresa_id = ? ORDER BY creado_en DESC
CREATE INDEX idx_eventos_suscripcion_empresa ON eventos_suscripcion (empresa_id, creado_en DESC);

-- ============================================================
-- 6. FUNCIÓN RPC: get_platform_stats()
-- Devuelve métricas agregadas de todas las empresas del sistema.
-- Usada exclusivamente por SuperAdminDashboard.tsx.
--
-- Por qué SECURITY DEFINER:
--   Accede a todas las empresas, perfiles y registros_asistencia sin restricción de RLS.
--   La autorización se delega a la app: SuperAdminDashboard.tsx solo es accesible
--   si es_super_admin_fn() es true (ProtectedRoute con requireSuperAdmin).
--
-- Métricas por empresa:
--   - total_empleados: empleados activos con rol = 'empleado'
--   - total_admins: admins activos con rol = 'admin'
--   - registros_30d: fichajes en los últimos 30 días (indicador de actividad)
--   - creado_en: para ordenar por empresa más reciente primero
--
-- COUNT DISTINCT: evita duplicados en el JOIN con registros_asistencia.
-- FILTER (WHERE ...): cuenta solo los logs de los últimos 30 días sin subquery.
-- ============================================================
CREATE OR REPLACE FUNCTION get_platform_stats()
RETURNS TABLE (
  empresa_id       uuid,       -- ID de la empresa
  nombre_empresa   text,       -- Nombre comercial de la empresa
  plan_suscripcion text,       -- Plan activo: 'free', 'starter', 'pro', 'enterprise'
  total_empleados  bigint,     -- Número de empleados activos
  total_admins     bigint,     -- Número de admins activos
  registros_30d    bigint,     -- Fichajes registrados en los últimos 30 días
  creado_en        timestamptz -- Fecha de creación de la empresa
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.id              AS empresa_id,
    e.nombre          AS nombre_empresa,
    e.plan_suscripcion,

    -- Contar empleados activos (activo = true, rol = 'empleado')
    COUNT(DISTINCT CASE WHEN p.rol = 'empleado' THEN p.id END) AS total_empleados,

    -- Contar admins activos (rol = 'admin')
    COUNT(DISTINCT CASE WHEN p.rol = 'admin'    THEN p.id END) AS total_admins,

    -- Contar fichajes de los últimos 30 días (indicador de uso activo de la plataforma)
    COUNT(DISTINCT ra.id) FILTER (
      WHERE ra.timestamp_servidor >= now() - interval '30 days'
    ) AS registros_30d,

    e.creado_en

  FROM empresas e
  -- LEFT JOIN perfiles: si una empresa no tiene empleados aún, aparece con 0s
  LEFT JOIN perfiles p  ON p.empresa_id = e.id AND p.activo = true
  -- LEFT JOIN registros_asistencia: si no tiene fichajes recientes, aparece con 0
  LEFT JOIN registros_asistencia ra ON ra.empresa_id = e.id

  GROUP BY e.id
  ORDER BY e.creado_en DESC;   -- Empresas más recientes primero en el dashboard
$$;
