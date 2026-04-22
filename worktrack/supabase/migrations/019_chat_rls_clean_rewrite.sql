-- Reescritura completa de políticas de chat.
-- Elimina dependencia de es_miembro_canal en SELECT policies.
-- Usa EXISTS correlated subquery en su lugar (sin recursión, sin función extra).

-- ── Limpiar todo lo anterior ─────────────────────────────────────
DROP POLICY IF EXISTS "canales_select_miembro"       ON canales_chat;
DROP POLICY IF EXISTS "canales_insert_empresa"        ON canales_chat;
DROP POLICY IF EXISTS "canales_delete_admin"          ON canales_chat;
DROP POLICY IF EXISTS "miembros_canal_select"         ON miembros_canal;
DROP POLICY IF EXISTS "miembros_canal_select_own"     ON miembros_canal;
DROP POLICY IF EXISTS "miembros_canal_insert_admin"   ON miembros_canal;
DROP POLICY IF EXISTS "miembros_canal_delete_admin"   ON miembros_canal;
DROP POLICY IF EXISTS "mensajes_select_miembro"       ON mensajes;
DROP POLICY IF EXISTS "mensajes_insert_miembro"       ON mensajes;
DROP POLICY IF EXISTS "mensajes_update_own"           ON mensajes;

-- ── canales_chat ─────────────────────────────────────────────────
-- SELECT: el usuario puede ver canales donde es miembro (EXISTS sin recursión
-- porque la política de miembros_canal no referencia canales_chat).
CREATE POLICY "canales_select_miembro" ON canales_chat
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM miembros_canal
      WHERE canal_id = canales_chat.id
        AND usuario_id = auth.uid()
    )
    OR es_super_admin_fn()
  );

-- INSERT: admin/supervisor de la empresa O super admin
CREATE POLICY "canales_insert_empresa" ON canales_chat
  FOR INSERT WITH CHECK (
    (empresa_id = empresa_id_auth() AND rol_auth() IN ('admin', 'supervisor'))
    OR es_super_admin_fn()
  );

-- DELETE: admin de la empresa O super admin
CREATE POLICY "canales_delete_admin" ON canales_chat
  FOR DELETE USING (
    (empresa_id = empresa_id_auth() AND rol_auth() = 'admin')
    OR es_super_admin_fn()
  );

-- ── miembros_canal ────────────────────────────────────────────────
-- SELECT: cada usuario solo ve sus propias filas (evita toda recursión).
-- Para ver otros miembros del canal se usa el RPC find_direct_channel o la UI
-- de administración con service_role.
CREATE POLICY "miembros_canal_select" ON miembros_canal
  FOR SELECT USING (usuario_id = auth.uid());

-- INSERT: admin/supervisor O super admin
CREATE POLICY "miembros_canal_insert_admin" ON miembros_canal
  FOR INSERT WITH CHECK (
    rol_auth() IN ('admin', 'supervisor')
    OR es_super_admin_fn()
  );

-- DELETE: admin/supervisor, el propio usuario (abandonar canal) O super admin
CREATE POLICY "miembros_canal_delete_admin" ON miembros_canal
  FOR DELETE USING (
    rol_auth() IN ('admin', 'supervisor')
    OR usuario_id = auth.uid()
    OR es_super_admin_fn()
  );

-- ── mensajes ──────────────────────────────────────────────────────
-- SELECT: el usuario puede leer mensajes de canales donde es miembro.
-- EXISTS sobre miembros_canal con política usuario_id = auth.uid() → sin recursión.
CREATE POLICY "mensajes_select_miembro" ON mensajes
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM miembros_canal
      WHERE canal_id = mensajes.canal_id
        AND usuario_id = auth.uid()
    )
  );

-- INSERT: el usuario puede enviar mensajes en canales donde es miembro.
CREATE POLICY "mensajes_insert_miembro" ON mensajes
  FOR INSERT WITH CHECK (
    enviado_por = auth.uid()
    AND EXISTS (
      SELECT 1 FROM miembros_canal
      WHERE canal_id = mensajes.canal_id
        AND usuario_id = auth.uid()
    )
  );

-- UPDATE: soft-delete propio O admin modera
CREATE POLICY "mensajes_update_own" ON mensajes
  FOR UPDATE USING (
    enviado_por = auth.uid()
    OR rol_auth() = 'admin'
  );

-- ── RPC: buscar canal directo existente entre dos usuarios ────────
CREATE OR REPLACE FUNCTION find_direct_channel(other_user_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT mc1.canal_id
  FROM miembros_canal mc1
  JOIN miembros_canal mc2 ON mc2.canal_id = mc1.canal_id
  JOIN canales_chat cc    ON cc.id         = mc1.canal_id
  WHERE mc1.usuario_id = auth.uid()
    AND mc2.usuario_id = other_user_id
    AND cc.tipo        = 'directo'
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION find_direct_channel(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
