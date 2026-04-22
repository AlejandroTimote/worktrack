-- Amplía las políticas de chat para permitir al super admin crear canales y añadir miembros.
-- El super admin puede tener cualquier rol en perfiles, por lo que las políticas
-- anteriores que chequeaban rol_auth() IN ('admin','supervisor') lo excluían.

DROP POLICY IF EXISTS "canales_insert_empresa" ON canales_chat;
CREATE POLICY "canales_insert_empresa" ON canales_chat
  FOR INSERT WITH CHECK (
    (empresa_id = empresa_id_auth() AND rol_auth() IN ('admin', 'supervisor'))
    OR es_super_admin_fn()
  );

DROP POLICY IF EXISTS "miembros_canal_insert_admin" ON miembros_canal;
CREATE POLICY "miembros_canal_insert_admin" ON miembros_canal
  FOR INSERT WITH CHECK (
    rol_auth() IN ('admin', 'supervisor')
    OR es_super_admin_fn()
  );

-- El super admin puede eliminar miembros de cualquier canal
DROP POLICY IF EXISTS "miembros_canal_delete_admin" ON miembros_canal;
CREATE POLICY "miembros_canal_delete_admin" ON miembros_canal
  FOR DELETE USING (
    rol_auth() IN ('admin', 'supervisor')
    OR usuario_id = auth.uid()
    OR es_super_admin_fn()
  );

-- El super admin puede eliminar cualquier canal
DROP POLICY IF EXISTS "canales_delete_admin" ON canales_chat;
CREATE POLICY "canales_delete_admin" ON canales_chat
  FOR DELETE USING (
    (empresa_id = empresa_id_auth() AND rol_auth() = 'admin')
    OR es_super_admin_fn()
  );

NOTIFY pgrst, 'reload schema';
