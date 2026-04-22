-- ============================================================
-- Migración 011: Configuración de roles + fix RLS auditoría
-- ============================================================
-- Cambios:
--   1. Tabla configuracion_roles: permite al super admin editar
--      etiquetas, descripciones y pantallas de cada rol.
--   2. Fix RLS en registros_auditoria: cualquier usuario autenticado
--      puede insertar sus propios registros (login, logout, fichajes).
--      Solo el super admin puede leer la auditoría completa.
--
-- Conexiones:
--   - src/pages/superadmin/RolesPage.tsx → gestiona configuracion_roles
--   - src/stores/authStore.ts            → inserta login/logout en auditoría
--   - supabase/functions/check-in        → inserta fichajes en auditoría
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- 1. TABLA: configuracion_roles
-- Almacena metadatos editables de cada rol del sistema.
-- El campo 'rol' corresponde al ENUM rol_usuario ('admin','supervisor','empleado').
-- El super admin puede editar etiqueta, descripcion, color y pantallas_json.
-- ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS configuracion_roles (
  rol            text PRIMARY KEY,           -- Identificador del rol (igual al ENUM)
  etiqueta       text NOT NULL,              -- Nombre visible: "Administrador", "Supervisor"
  descripcion    text NOT NULL DEFAULT '',   -- Descripción detallada del rol
  color          text NOT NULL DEFAULT 'gray', -- Color: 'blue', 'green', 'gray', 'purple'
  pantallas_json jsonb NOT NULL DEFAULT '[]', -- Array de {nombre, ruta, icono} accesibles
  activo         boolean NOT NULL DEFAULT true,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

-- Poblar con los 3 roles existentes del sistema
INSERT INTO configuracion_roles (rol, etiqueta, descripcion, color, pantallas_json) VALUES
  ('admin', 'Administrador',
   'Gestiona completamente la empresa: empleados, horarios, zonas GPS, reportes y suscripción.',
   'blue',
   '[
     {"nombre":"Dashboard","ruta":"/admin","icono":"▦"},
     {"nombre":"Empleados","ruta":"/admin/employees","icono":"👥"},
     {"nombre":"Horarios","ruta":"/admin/shifts","icono":"🕐"},
     {"nombre":"Zonas GPS","ruta":"/admin/geofences","icono":"📍"},
     {"nombre":"Asistencia","ruta":"/admin/attendance","icono":"📋"},
     {"nombre":"Alertas","ruta":"/admin/alerts","icono":"🔔"},
     {"nombre":"Mensajes","ruta":"/admin/chat","icono":"💬"},
     {"nombre":"Reportes","ruta":"/admin/reports","icono":"📊"},
     {"nombre":"Auditoría","ruta":"/admin/corrections","icono":"🔏"},
     {"nombre":"Suscripción","ruta":"/admin/subscription","icono":"💳"}
   ]'::jsonb
  ),
  ('supervisor', 'Supervisor',
   'Supervisa su departamento: asistencia, alertas y comunicación con su equipo.',
   'green',
   '[
     {"nombre":"Mi equipo","ruta":"/supervisor","icono":"👥"},
     {"nombre":"Asistencia","ruta":"/supervisor/attendance","icono":"📋"},
     {"nombre":"Alertas","ruta":"/supervisor/alerts","icono":"🔔"},
     {"nombre":"Mensajes","ruta":"/supervisor/chat","icono":"💬"}
   ]'::jsonb
  ),
  ('empleado', 'Empleado',
   'Registra entradas y salidas, y consulta su historial personal de asistencia.',
   'gray',
   '[
     {"nombre":"Fichar","ruta":"/employee","icono":"⏱"},
     {"nombre":"Mi historial","ruta":"/employee/history","icono":"📋"},
     {"nombre":"Mensajes","ruta":"/employee/chat","icono":"💬"}
   ]'::jsonb
  )
ON CONFLICT (rol) DO NOTHING;

-- Trigger: actualiza actualizado_en automáticamente
CREATE OR REPLACE FUNCTION touch_configuracion_roles()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.actualizado_en := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_touch_configuracion_roles
  BEFORE UPDATE ON configuracion_roles
  FOR EACH ROW EXECUTE FUNCTION touch_configuracion_roles();

-- RLS para configuracion_roles
ALTER TABLE configuracion_roles ENABLE ROW LEVEL SECURITY;

-- Todos los autenticados pueden leer (necesario para que el app muestre labels)
CREATE POLICY "roles_config_select_auth" ON configuracion_roles
  FOR SELECT USING (auth.role() = 'authenticated');

-- Solo super admin puede modificar
CREATE POLICY "roles_config_all_superadmin" ON configuracion_roles
  FOR ALL USING (es_super_admin_fn());

-- ────────────────────────────────────────────────────────────
-- 2. FIX RLS: registros_auditoria
-- El insert previo solo permitía al super admin.
-- Ahora cualquier usuario autenticado puede insertar sus propios registros
-- (login, logout, fichajes). El super admin puede insertar cualquier registro.
-- ────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "auditoria_insert_superadmin" ON registros_auditoria;

-- Usuarios autenticados insertan solo registros suyos (usuario_id = su propio id)
CREATE POLICY "auditoria_insert_own" ON registros_auditoria
  FOR INSERT WITH CHECK (
    usuario_id = auth.uid()       -- usuarios normales: solo sus registros
    OR es_super_admin_fn()        -- super admin: puede insertar cualquiera
    OR auth.role() = 'service_role' -- Edge Functions con service_role key
  );
