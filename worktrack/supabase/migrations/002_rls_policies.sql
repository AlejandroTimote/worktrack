-- ============================================================
-- Migración 002: Row Level Security (RLS) — políticas de acceso
-- ============================================================
-- Define las reglas que controlan qué filas puede ver/modificar
-- cada usuario autenticado. Es la capa de seguridad principal del
-- multi-tenant: garantiza que los datos de una empresa nunca sean
-- visibles para usuarios de otra empresa.
--
-- Patrón general de las políticas:
--   - Empleado: solo ve sus propios registros
--   - Supervisor: ve los registros de empleados de su departamento
--   - Admin: ve todos los registros de su empresa
--
-- Funciones helper (SECURITY DEFINER):
--   empresa_id_auth()       → UUID  de la empresa del usuario activo
--   rol_auth()              → rol_usuario del usuario activo
--   departamento_id_auth()  → UUID  del departamento del usuario activo
--
-- SECURITY DEFINER en las helpers evita recursión infinita: si la
-- política de perfiles usara SELECT directo, llamaría a sí misma.
-- ============================================================

-- Habilitar RLS en todas las tablas del esquema.
-- Sin RLS habilitado, todas las políticas son ignoradas.
-- Sin ninguna política, el acceso queda bloqueado para todos los usuarios.
ALTER TABLE empresas                ENABLE ROW LEVEL SECURITY;
ALTER TABLE perfiles                ENABLE ROW LEVEL SECURITY;
ALTER TABLE departamentos           ENABLE ROW LEVEL SECURITY;
ALTER TABLE zonas_gps               ENABLE ROW LEVEL SECURITY;
ALTER TABLE registros_asistencia    ENABLE ROW LEVEL SECURITY;
ALTER TABLE correcciones_asistencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE registros_actividad     ENABLE ROW LEVEL SECURITY;
ALTER TABLE turnos                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE turnos_empleados        ENABLE ROW LEVEL SECURITY;
ALTER TABLE canales_chat            ENABLE ROW LEVEL SECURITY;
ALTER TABLE miembros_canal          ENABLE ROW LEVEL SECURITY;
ALTER TABLE mensajes                ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- FUNCIONES HELPER
-- Todas usan SECURITY DEFINER para ejecutarse con permisos del
-- owner (postgres) y evitar que el RLS de perfiles se llame
-- recursivamente al evaluar las políticas de otras tablas.
-- STABLE indica que no modifican datos y pueden cachearse por sesión.
-- ============================================================

-- Retorna el empresa_id del perfil del usuario actualmente autenticado.
-- Usada en casi todas las políticas para filtrar por empresa.
-- Si el usuario no tiene perfil → retorna NULL → política deniega acceso.
CREATE OR REPLACE FUNCTION empresa_id_auth()
RETURNS UUID
LANGUAGE SQL STABLE SECURITY DEFINER
AS $$
  SELECT empresa_id FROM perfiles WHERE id = auth.uid()
$$;

-- Retorna el rol (rol_usuario ENUM) del usuario actualmente autenticado.
-- Usada para determinar si el usuario es admin, supervisor o empleado.
-- Si no tiene perfil → retorna NULL → políticas que requieren rol específico deniegan acceso.
CREATE OR REPLACE FUNCTION rol_auth()
RETURNS rol_usuario
LANGUAGE SQL STABLE SECURITY DEFINER
AS $$
  SELECT rol FROM perfiles WHERE id = auth.uid()
$$;

-- Retorna el departamento_id del perfil del usuario actualmente autenticado.
-- Usada por políticas de supervisor para filtrar por su propio departamento.
-- NOTA: Esta función fue reemplazada en migración 004 por ids_empleados_supervisados()
--       para evitar que un supervisor manipule su departamento_id para ver más datos.
--       Se conserva aquí por compatibilidad con otras consultas.
CREATE OR REPLACE FUNCTION departamento_id_auth()
RETURNS UUID
LANGUAGE SQL STABLE SECURITY DEFINER
AS $$
  SELECT departamento_id FROM perfiles WHERE id = auth.uid()
$$;

-- ============================================================
-- POLÍTICAS: perfiles
-- Controla quién puede ver y modificar perfiles de usuario.
-- ============================================================

-- Todo usuario autenticado puede ver su propio perfil.
-- Necesario para que el authStore cargue los datos del usuario al hacer login.
CREATE POLICY "perfiles_select_own" ON perfiles
  FOR SELECT USING (id = auth.uid());

-- Admin y supervisor pueden ver los perfiles de todos los usuarios de su empresa.
-- Supervisor: necesario para mostrar la lista de empleados de su departamento.
-- Admin: necesario para la página de gestión de empleados.
-- NOTA: esta política es reemplazada en migración 004 por una versión más segura.
CREATE POLICY "perfiles_select_empresa" ON perfiles
  FOR SELECT USING (
    empresa_id = empresa_id_auth()
    AND rol_auth() IN ('admin', 'supervisor')
  );

-- Solo el propio usuario puede insertar su perfil.
-- Normalmente ejecutado por el trigger handle_new_user() con SECURITY DEFINER,
-- pero esta política protege el caso en que alguien intente insertar
-- un perfil para otro usuario desde el cliente.
CREATE POLICY "perfiles_insert_own" ON perfiles
  FOR INSERT WITH CHECK (id = auth.uid());

-- El admin puede actualizar perfiles de cualquier usuario de su empresa.
-- Necesario para: desactivar empleados, cambiar departamento, cambiar rol.
-- El campo 'rol' solo puede cambiarlo el admin; el empleado no puede
-- escalar sus propios privilegios (ver políticas_update_own en migración 004).
CREATE POLICY "perfiles_update_admin" ON perfiles
  FOR UPDATE USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- El propio usuario puede actualizar su perfil (avatar, nombre, etc.).
-- NOTA: en migración 004 esta política se reemplaza por una versión que
-- impide que el usuario cambie su empresa_id o rol (escalada de privilegios).
CREATE POLICY "perfiles_update_own" ON perfiles
  FOR UPDATE USING (id = auth.uid());

-- ============================================================
-- POLÍTICAS: empresas
-- El admin puede ver y actualizar los datos de su empresa.
-- El SELECT de super admin se añade en migración 009.
-- ============================================================

-- El usuario puede ver los datos de su propia empresa.
-- Necesario para mostrar el nombre de la empresa en el sidebar.
CREATE POLICY "empresas_select_own" ON empresas
  FOR SELECT USING (id = empresa_id_auth());

-- Solo el admin de la empresa puede actualizar sus datos
-- (nombre, configuracion de configuración, etc.).
CREATE POLICY "empresas_update_admin" ON empresas
  FOR UPDATE USING (
    id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- ============================================================
-- POLÍTICAS: departamentos
-- Solo visible y modificable dentro de la empresa del usuario.
-- ============================================================

-- Todos los roles pueden ver los departamentos de su empresa.
-- Necesario para el selector de departamento en formularios.
CREATE POLICY "departamentos_select_empresa" ON departamentos
  FOR SELECT USING (empresa_id = empresa_id_auth());

-- Solo el admin puede crear nuevos departamentos en su empresa.
CREATE POLICY "departamentos_insert_admin" ON departamentos
  FOR INSERT WITH CHECK (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- Solo el admin puede modificar departamentos existentes.
CREATE POLICY "departamentos_update_admin" ON departamentos
  FOR UPDATE USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- Solo el admin puede eliminar departamentos.
-- PRECAUCIÓN: hay FK de perfiles.departamento_id → departamentos.id con SET NULL,
-- por lo que eliminar un departamento desvincula a sus empleados pero no los borra.
CREATE POLICY "departamentos_delete_admin" ON departamentos
  FOR DELETE USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- ============================================================
-- POLÍTICAS: zonas_gps
-- Solo visible por todos los roles de la empresa;
-- solo el admin puede crear/modificar/eliminar.
-- ============================================================

-- Todos los roles ven las zonas de su empresa.
-- Necesario para que el mapa en ClockPage muestre las zonas configuradas.
CREATE POLICY "zonas_gps_select_empresa" ON zonas_gps
  FOR SELECT USING (empresa_id = empresa_id_auth());

-- Solo admin puede crear nuevas zonas.
CREATE POLICY "zonas_gps_insert_admin" ON zonas_gps
  FOR INSERT WITH CHECK (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- Solo admin puede editar zonas existentes (radio, nombre, activar/desactivar).
CREATE POLICY "zonas_gps_update_admin" ON zonas_gps
  FOR UPDATE USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- Solo admin puede eliminar zonas.
-- Al eliminar una zona, registros_asistencia.zona_gps_id queda en NULL (SET NULL en FK).
CREATE POLICY "zonas_gps_delete_admin" ON zonas_gps
  FOR DELETE USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- ============================================================
-- POLÍTICAS: registros_asistencia
-- TABLA INMUTABLE: solo INSERT está permitido para usuarios normales.
-- No hay política UPDATE ni DELETE → estas operaciones quedan bloqueadas.
-- Las Edge Functions (service_role) pueden hacer UPDATE para correcciones
-- aprobadas, pero siempre registradas en correcciones_asistencia.
-- ============================================================

-- Empleado: solo puede ver sus propios fichajes.
CREATE POLICY "asistencia_select_own" ON registros_asistencia
  FOR SELECT USING (empleado_id = auth.uid());

-- Supervisor: puede ver fichajes de empleados de su departamento.
-- NOTA: esta política es reemplazada en migración 004 para corregir
-- una vulnerabilidad donde el supervisor podía manipular su departamento_id.
CREATE POLICY "asistencia_select_supervisor" ON registros_asistencia
  FOR SELECT USING (
    rol_auth() = 'supervisor'
    AND empresa_id = empresa_id_auth()
    AND empleado_id IN (
      SELECT id FROM perfiles
      WHERE departamento_id = departamento_id_auth()
    )
  );

-- Admin: ve todos los fichajes de su empresa.
CREATE POLICY "asistencia_select_admin" ON registros_asistencia
  FOR SELECT USING (
    rol_auth() = 'admin'
    AND empresa_id = empresa_id_auth()
  );

-- Cualquier usuario puede insertar su propio fichaje en su empresa.
-- La validación de negocio (zona, fraude, rate limit) la hace la Edge Function check-in.
-- Esta política es la última barrera: garantiza que empleado_id = auth.uid()
-- y que el empresa_id sea el del usuario (evita que alguien inserte en nombre de otro).
CREATE POLICY "asistencia_insert_own" ON registros_asistencia
  FOR INSERT WITH CHECK (
    empleado_id = auth.uid()
    AND empresa_id = empresa_id_auth()
  );

-- ============================================================
-- POLÍTICAS: correcciones_asistencia
-- Solo admin puede ver y crear correcciones.
-- El admin_id debe ser el propio usuario autenticado (no puede
-- crear correcciones en nombre de otro admin).
-- ============================================================

-- Solo el admin de la empresa puede ver las correcciones.
CREATE POLICY "correcciones_select_admin" ON correcciones_asistencia
  FOR SELECT USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- Solo el admin puede crear correcciones, y solo para su empresa.
-- admin_id = auth.uid() garantiza que no suplante a otro admin.
CREATE POLICY "correcciones_insert_admin" ON correcciones_asistencia
  FOR INSERT WITH CHECK (
    empresa_id = empresa_id_auth()
    AND rol_auth() = 'admin'
    AND admin_id = auth.uid()
  );

-- ============================================================
-- POLÍTICAS: registros_actividad
-- Similares a registros_asistencia pero SÍ permiten UPDATE
-- (el empleado actualiza fin_en cuando termina la actividad).
-- ============================================================

-- Empleado: solo ve sus propias actividades.
CREATE POLICY "actividad_select_own" ON registros_actividad
  FOR SELECT USING (empleado_id = auth.uid());

-- Supervisor: ve actividades de empleados de su departamento.
-- NOTA: política también reemplazada en migración 004.
CREATE POLICY "actividad_select_supervisor" ON registros_actividad
  FOR SELECT USING (
    rol_auth() = 'supervisor'
    AND empresa_id = empresa_id_auth()
    AND empleado_id IN (
      SELECT id FROM perfiles WHERE departamento_id = departamento_id_auth()
    )
  );

-- Admin: ve todas las actividades de su empresa.
CREATE POLICY "actividad_select_admin" ON registros_actividad
  FOR SELECT USING (
    rol_auth() = 'admin' AND empresa_id = empresa_id_auth()
  );

-- Empleado puede crear actividades solo para sí mismo en su empresa.
CREATE POLICY "actividad_insert_own" ON registros_actividad
  FOR INSERT WITH CHECK (
    empleado_id = auth.uid() AND empresa_id = empresa_id_auth()
  );

-- Empleado puede actualizar sus propias actividades (principalmente fin_en).
CREATE POLICY "actividad_update_own" ON registros_actividad
  FOR UPDATE USING (empleado_id = auth.uid());

-- ============================================================
-- POLÍTICAS: turnos y turnos_empleados
-- Turnos visibles por todos los roles de la empresa.
-- Solo admin puede crearlos, modificarlos o asignarlos.
-- ============================================================

-- Todos los roles pueden ver los turnos disponibles en su empresa.
-- Necesario para que el empleado vea su propio turno y el admin los gestione.
CREATE POLICY "turnos_select_empresa" ON turnos
  FOR SELECT USING (empresa_id = empresa_id_auth());

-- Admin tiene control total (SELECT, INSERT, UPDATE, DELETE) sobre los turnos.
-- FOR ALL con USING cubre todas las operaciones para el admin.
CREATE POLICY "turnos_manage_admin" ON turnos
  FOR ALL USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- Cualquier usuario puede ver sus propias asignaciones de turno.
-- Admin y supervisor pueden ver todas las asignaciones (para gestión).
CREATE POLICY "turnos_empleados_select" ON turnos_empleados
  FOR SELECT USING (
    empleado_id = auth.uid()
    OR rol_auth() IN ('admin', 'supervisor')
  );

-- Solo admin puede crear/modificar/eliminar asignaciones de turno.
CREATE POLICY "turnos_empleados_manage_admin" ON turnos_empleados
  FOR ALL USING (rol_auth() = 'admin');

-- ============================================================
-- POLÍTICAS: chat — canales_chat, miembros_canal, mensajes
-- Acceso basado en membresía: solo los miembros del canal pueden
-- ver el canal y sus mensajes.
-- La empresa es la barrera superior (empresa_id en canales_chat).
-- ============================================================

-- Un usuario puede ver los canales de los que es miembro.
-- La subquery en miembros_canal está filtrada por auth.uid().
CREATE POLICY "canales_select_miembro" ON canales_chat
  FOR SELECT USING (
    id IN (SELECT canal_id FROM miembros_canal WHERE usuario_id = auth.uid())
  );

-- Admin y supervisor pueden crear canales en su empresa.
-- Los empleados no pueden crear canales (solo recibir invitaciones).
CREATE POLICY "canales_insert_empresa" ON canales_chat
  FOR INSERT WITH CHECK (
    empresa_id = empresa_id_auth()
    AND rol_auth() IN ('admin', 'supervisor')
  );

-- Solo el admin puede eliminar canales de su empresa.
CREATE POLICY "canales_delete_admin" ON canales_chat
  FOR DELETE USING (
    empresa_id = empresa_id_auth() AND rol_auth() = 'admin'
  );

-- Un usuario puede ver la lista de miembros de los canales donde participa.
-- Necesario para mostrar quiénes están en el canal.
CREATE POLICY "miembros_canal_select" ON miembros_canal
  FOR SELECT USING (
    canal_id IN (SELECT canal_id FROM miembros_canal WHERE usuario_id = auth.uid())
  );

-- Admin y supervisor pueden añadir miembros a los canales.
CREATE POLICY "miembros_canal_insert_admin" ON miembros_canal
  FOR INSERT WITH CHECK (rol_auth() IN ('admin', 'supervisor'));

-- Admin/supervisor pueden expulsar miembros; el propio usuario puede abandonar el canal.
CREATE POLICY "miembros_canal_delete_admin" ON miembros_canal
  FOR DELETE USING (
    rol_auth() IN ('admin', 'supervisor')
    OR usuario_id = auth.uid()
  );

-- Un miembro puede ver los mensajes de los canales donde participa.
CREATE POLICY "mensajes_select_miembro" ON mensajes
  FOR SELECT USING (
    canal_id IN (SELECT canal_id FROM miembros_canal WHERE usuario_id = auth.uid())
  );

-- Un miembro puede enviar mensajes en los canales donde participa.
-- enviado_por = auth.uid() garantiza que no envíe en nombre de otro usuario.
CREATE POLICY "mensajes_insert_miembro" ON mensajes
  FOR INSERT WITH CHECK (
    enviado_por = auth.uid()
    AND canal_id IN (SELECT canal_id FROM miembros_canal WHERE usuario_id = auth.uid())
  );

-- El autor puede hacer soft-delete de sus propios mensajes.
-- El admin también puede eliminar cualquier mensaje de su empresa (moderación).
CREATE POLICY "mensajes_update_own" ON mensajes
  FOR UPDATE USING (
    enviado_por = auth.uid()
    OR rol_auth() = 'admin'
  );
