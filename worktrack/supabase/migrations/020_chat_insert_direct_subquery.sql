-- Reemplaza la política INSERT de canales_chat usando subquery directa
-- en lugar de funciones helper, evitando cualquier problema de caché o permisos.

DROP POLICY IF EXISTS "canales_insert_empresa" ON canales_chat;

CREATE POLICY "canales_insert_empresa" ON canales_chat
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND empresa_id = (
      SELECT p.empresa_id FROM perfiles p WHERE p.id = auth.uid() LIMIT 1
    )
    AND (
      (SELECT p.rol::text FROM perfiles p WHERE p.id = auth.uid() LIMIT 1) IN ('admin', 'supervisor')
      OR (SELECT p.es_super_admin FROM perfiles p WHERE p.id = auth.uid() LIMIT 1) = true
    )
  );

NOTIFY pgrst, 'reload schema';
