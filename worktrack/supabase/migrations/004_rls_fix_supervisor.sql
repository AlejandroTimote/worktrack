-- ============================================================
-- Migración 004: Corrección de seguridad en políticas RLS del supervisor
-- ============================================================
-- VULNERABILIDAD CORREGIDA:
--   La política original de asistencia_select_supervisor usaba
--   departamento_id_auth() para filtrar empleados del mismo departamento
--   que el supervisor. Pero departamento_id_auth() lee perfiles.departamento_id,
--   que el propio supervisor podía modificar si tenía política UPDATE propia.
--
--   Si un supervisor cambiaba su departamento_id a otro departamento,
--   podía ver los fichajes de empleados que no supervisa.
--
-- SOLUCIÓN:
--   Nueva función ids_empleados_supervisados() que usa departamentos.supervisor_id
--   (campo que solo el admin puede modificar) en lugar de perfiles.departamento_id.
--   Así, la lista de empleados supervisados está basada en la configuración
--   del admin, no en los datos del propio supervisor.
--
-- Conexiones:
--   - empresa_id_auth()        → helper de migración 002, aún usado
--   - rol_auth()               → helper de migración 002, aún usado
--   - Sidebar.tsx              → supervisor ve /supervisor/attendance con RLS aplicado
--   - AttendancePage.tsx       → llama a fetchLogs() que usa estas políticas
-- ============================================================

-- Eliminar las políticas vulnerables antes de recrearlas
DROP POLICY IF EXISTS "asistencia_select_supervisor" ON registros_asistencia;
DROP POLICY IF EXISTS "actividad_select_supervisor"  ON registros_actividad;
DROP POLICY IF EXISTS "perfiles_select_empresa"      ON perfiles;

-- ============================================================
-- NUEVA FUNCIÓN: ids_empleados_supervisados()
-- Devuelve el SET de UUIDs de empleados que el usuario actual supervisa.
-- Un supervisor supervisa a todos los empleados cuyos departamentos
-- tienen departamentos.supervisor_id = auth.uid().
--
-- Por qué RETURNS SETOF UUID en lugar de un array:
--   Permite usarla directamente con IN (SELECT ids_empleados_supervisados())
--   que Postgres optimiza mejor que = ANY(ARRAY[...]).
--
-- STABLE + SECURITY DEFINER:
--   - STABLE: no modifica datos, puede cachearse dentro de la transacción.
--   - SECURITY DEFINER: accede a perfiles y departamentos como postgres,
--     evitando que el RLS de esas tablas filtre los resultados de la función.
-- ============================================================
CREATE OR REPLACE FUNCTION ids_empleados_supervisados()
RETURNS SETOF UUID
LANGUAGE SQL STABLE SECURITY DEFINER
AS $$
  SELECT p.id
  FROM perfiles p
  JOIN departamentos d ON d.id = p.departamento_id
  WHERE d.supervisor_id = auth.uid()          -- Solo departamentos donde el usuario es supervisor
    AND p.empresa_id = empresa_id_auth()      -- Limitado a la propia empresa (multi-tenant seguro)
$$;

-- ============================================================
-- POLÍTICA CORREGIDA: registros_asistencia para supervisor
-- Ahora usa ids_empleados_supervisados() en lugar de departamento_id_auth().
-- El supervisor no puede manipular qué empleados ve cambiando su departamento_id.
-- ============================================================
CREATE POLICY "asistencia_select_supervisor" ON registros_asistencia
  FOR SELECT USING (
    rol_auth() = 'supervisor'
    AND empresa_id = empresa_id_auth()
    AND empleado_id IN (SELECT ids_empleados_supervisados())
  );

-- ============================================================
-- POLÍTICA CORREGIDA: registros_actividad para supervisor
-- Mismo fix: basado en supervisor_id del departamento, no en el departamento_id del supervisor.
-- ============================================================
CREATE POLICY "actividad_select_supervisor" ON registros_actividad
  FOR SELECT USING (
    rol_auth() = 'supervisor'
    AND empresa_id = empresa_id_auth()
    AND empleado_id IN (SELECT ids_empleados_supervisados())
  );

-- ============================================================
-- POLÍTICA CORREGIDA: perfiles para supervisor
-- El supervisor puede ver:
--   - Su propio perfil (id = auth.uid())
--   - Los perfiles de los empleados que supervisa (ids_empleados_supervisados())
-- El admin puede ver todos los perfiles de su empresa.
-- Un empleado solo ve su propio perfil (cubierto por "perfiles_select_own" de migración 002).
-- ============================================================
CREATE POLICY "perfiles_select_empresa" ON perfiles
  FOR SELECT USING (
    empresa_id = empresa_id_auth()
    AND (
      rol_auth() = 'admin'
      OR (
        rol_auth() = 'supervisor'
        AND (
          id = auth.uid()                              -- El supervisor ve su propio perfil
          OR id IN (SELECT ids_empleados_supervisados()) -- Y el de sus supervisados
        )
      )
    )
  );

-- ============================================================
-- POLÍTICA CORREGIDA: perfiles UPDATE propio
-- Reemplaza la política permisiva de migración 002.
-- El usuario puede actualizar su propio perfil (nombre, avatar, etc.)
-- PERO NO puede cambiar su empresa_id ni su rol.
--
-- WITH CHECK garantiza que los valores nuevos (no solo las condiciones de acceso)
-- cumplan la restricción: el empresa_id y rol deben permanecer iguales.
--
-- Esto previene escalada de privilegios:
--   - Un empleado no puede cambiarse a 'admin' editando su propio perfil.
--   - Un admin de empresa A no puede moverse a empresa B.
-- ============================================================
DROP POLICY IF EXISTS "perfiles_update_own" ON perfiles;

CREATE POLICY "perfiles_update_own" ON perfiles
  FOR UPDATE
  USING (id = auth.uid())   -- Solo puede actualizar su propio perfil
  WITH CHECK (
    -- Los campos sensibles deben mantenerse igual que antes del UPDATE
    empresa_id = (SELECT empresa_id FROM perfiles WHERE id = auth.uid())
    AND rol   = (SELECT rol       FROM perfiles WHERE id = auth.uid())
  );
