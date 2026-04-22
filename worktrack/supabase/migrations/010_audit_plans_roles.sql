-- ============================================================
-- Migración 010: Tabla de planes y registro de auditoría
-- ============================================================
-- Añade:
--   1. planes           → catálogo de planes de suscripción disponibles
--   2. registros_auditoria → log inmutable de todas las acciones admin
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. TABLA: planes
--    Catálogo de los planes de suscripción que ofrece WorkTrack.
--    Los admins de empresa no pueden modificarlos; solo el super
--    admin (a través de PlanesPage) puede editar precios, límites
--    y características.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE planes (
  id                 text         PRIMARY KEY,           -- 'free' | 'starter' | 'pro' | 'enterprise'
  nombre             text         NOT NULL,
  descripcion        text         NOT NULL DEFAULT '',
  precio_mensual     numeric(10,2) NOT NULL DEFAULT 0,
  limite_empleados   integer,                             -- NULL = sin límite
  caracteristicas    jsonb        NOT NULL DEFAULT '[]',  -- array de strings con features del plan
  activo             boolean      NOT NULL DEFAULT true,
  creado_en          timestamptz  NOT NULL DEFAULT now()
);

COMMENT ON TABLE planes IS
  'Catálogo de planes de suscripción de la plataforma WorkTrack. '
  'Solo el super admin puede modificar registros. Los admins de empresa '
  'solo pueden leer para mostrar información de su plan actual.';

-- Datos iniciales de los 4 planes disponibles
INSERT INTO planes (id, nombre, descripcion, precio_mensual, limite_empleados, caracteristicas) VALUES
  (
    'free',
    'Free',
    'Plan gratuito para equipos pequeños que quieren probar WorkTrack.',
    0.00,
    5,
    '["Fichaje básico", "Dashboard", "Historial 30 días"]'::jsonb
  ),
  (
    'starter',
    'Starter',
    'Ideal para pequeñas empresas que necesitan control de asistencia completo.',
    29.00,
    25,
    '["Todo Free", "Reportes PDF", "Zonas GPS", "Chat"]'::jsonb
  ),
  (
    'pro',
    'Pro',
    'Para empresas en crecimiento con necesidades avanzadas de control y seguridad.',
    79.00,
    100,
    '["Todo Starter", "Anti-fraude avanzado", "Biometría", "API acceso", "Historial ilimitado"]'::jsonb
  ),
  (
    'enterprise',
    'Enterprise',
    'Solución completa para grandes empresas con soporte dedicado y SLA garantizado.',
    199.00,
    NULL,
    '["Todo Pro", "SLA 99.9%", "Soporte dedicado", "Onboarding personalizado", "Facturación personalizada"]'::jsonb
  );

-- ─────────────────────────────────────────────────────────────
-- 2. TABLA: registros_auditoria
--    Log inmutable de todas las acciones importantes realizadas
--    en el panel de super admin (y acciones de admins de empresa
--    que se quieran auditar). Solo INSERT, nunca UPDATE/DELETE.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE registros_auditoria (
  id               uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  usuario_id       uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  usuario_email    text        NOT NULL DEFAULT '',
  accion           text        NOT NULL,  -- 'crear' | 'actualizar' | 'eliminar' | 'cambio_plan' | 'login' | 'toggle_superadmin' | 'toggle_activo'
  entidad          text        NOT NULL,  -- 'empresa' | 'usuario' | 'plan' | 'perfil' | 'sistema'
  registro_id      text,                  -- UUID o ID del registro afectado (puede ser NULL para acciones globales)
  descripcion      text        NOT NULL,  -- Descripción legible: "Empresa 'Acme Corp' creada"
  datos_anteriores jsonb,                 -- Estado del registro ANTES del cambio (NULL para crear)
  datos_nuevos     jsonb,                 -- Estado del registro DESPUÉS del cambio (NULL para eliminar)
  creado_en        timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE registros_auditoria IS
  'Registro inmutable de auditoría. Cada fila documenta una acción '
  'relevante realizada en la plataforma: creación, modificación o '
  'eliminación de entidades. Solo el super admin puede leer este tabla. '
  'Nadie puede hacer UPDATE ni DELETE (garantizado por RLS).';

COMMENT ON COLUMN registros_auditoria.accion IS
  'Tipo de acción: crear, actualizar, eliminar, cambio_plan, login, toggle_superadmin, toggle_activo';

COMMENT ON COLUMN registros_auditoria.entidad IS
  'Entidad afectada: empresa, usuario, plan, perfil, sistema';

COMMENT ON COLUMN registros_auditoria.datos_anteriores IS
  'Snapshot del registro antes del cambio. NULL cuando se crea un registro nuevo.';

COMMENT ON COLUMN registros_auditoria.datos_nuevos IS
  'Snapshot del registro después del cambio. NULL cuando se elimina un registro.';

-- Índices para búsquedas eficientes en la página de auditoría
CREATE INDEX idx_auditoria_creado_en ON registros_auditoria (creado_en DESC);
CREATE INDEX idx_auditoria_entidad   ON registros_auditoria (entidad);
CREATE INDEX idx_auditoria_usuario   ON registros_auditoria (usuario_id);
CREATE INDEX idx_auditoria_accion    ON registros_auditoria (accion);

-- ─────────────────────────────────────────────────────────────
-- 3. ROW LEVEL SECURITY
-- ─────────────────────────────────────────────────────────────

-- Activar RLS en ambas tablas
ALTER TABLE registros_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE planes               ENABLE ROW LEVEL SECURITY;

-- ── Políticas para registros_auditoria ──────────────────────
-- Solo el super admin puede leer el log de auditoría.
-- La escritura también pasa por el super admin (desde el frontend)
-- o desde funciones SQL con SECURITY DEFINER en el futuro.
CREATE POLICY "auditoria_select_superadmin" ON registros_auditoria
  FOR SELECT
  USING (es_super_admin_fn());

CREATE POLICY "auditoria_insert_superadmin" ON registros_auditoria
  FOR INSERT
  WITH CHECK (es_super_admin_fn());

-- Nadie puede UPDATE ni DELETE en esta tabla (audit trail inmutable)
-- (no se crean políticas UPDATE/DELETE → quedan bloqueadas por defecto)

-- ── Políticas para planes ────────────────────────────────────
-- Lectura: cualquier usuario autenticado puede ver los planes
--   (necesario para la página de suscripción del admin de empresa).
-- Escritura: solo el super admin puede crear, modificar o eliminar planes.
CREATE POLICY "planes_select_auth" ON planes
  FOR SELECT
  USING (auth.role() = 'authenticated');

CREATE POLICY "planes_all_superadmin" ON planes
  FOR ALL
  USING (es_super_admin_fn());
