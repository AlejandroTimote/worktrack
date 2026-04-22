-- Permite a empleados crear canales directos (DM) y añadir miembros en ellos.
--
-- Problema: la política INSERT de canales_chat solo permitía admin/supervisor,
-- bloqueando a empleados al intentar iniciar un mensaje directo.
--
-- Cambios:
--   1. canales_chat INSERT: empleados pueden crear canales tipo 'directo' únicamente.
--   2. miembros_canal INSERT: empleados pueden añadir miembros a DMs que ellos crearon.
--
-- Restricciones mantenidas:
--   - Empleados NO pueden crear canales de tipo 'grupo' ni 'anuncio'.
--   - Empleados solo pueden añadir miembros a canales donde son el creador.
--   - Admin/supervisor mantienen acceso completo.

-- ── canales_chat INSERT ───────────────────────────────────────────────────────
-- Reemplaza la política de puede_crear_canal() para incluir empleados en DMs.
DROP POLICY IF EXISTS "canales_insert_empresa" ON canales_chat;

CREATE POLICY "canales_insert_empresa" ON canales_chat
  FOR INSERT WITH CHECK (
    -- Admin/supervisor: pueden crear cualquier tipo de canal en su empresa
    (empresa_id = empresa_id_auth() AND rol_auth() IN ('admin', 'supervisor'))
    -- Empleado: solo canales directos (mensajes privados entre dos personas)
    OR (empresa_id = empresa_id_auth() AND rol_auth() = 'empleado' AND tipo = 'directo')
    -- Super admin: sin restricciones
    OR es_super_admin_fn()
  );

-- ── miembros_canal INSERT ─────────────────────────────────────────────────────
-- Permite a empleados añadir miembros a canales directos que ellos crearon.
-- La política SELECT de canales_chat ya incluye "creado_por = auth.uid()",
-- así que el EXISTS puede resolverse sin recursión.
DROP POLICY IF EXISTS "miembros_canal_insert_admin" ON miembros_canal;

CREATE POLICY "miembros_canal_insert_admin" ON miembros_canal
  FOR INSERT WITH CHECK (
    -- Admin/supervisor: pueden añadir miembros a cualquier canal
    rol_auth() IN ('admin', 'supervisor')
    -- Empleado: solo en canales directos que ellos crearon
    OR EXISTS (
      SELECT 1 FROM canales_chat cc
      WHERE cc.id = canal_id
        AND cc.creado_por = auth.uid()
        AND cc.tipo = 'directo'
    )
    -- Super admin: sin restricciones
    OR es_super_admin_fn()
  );

NOTIFY pgrst, 'reload schema';
