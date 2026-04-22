-- Fix: INSERT .select() en canales_chat falla con 403 aunque el INSERT
-- sí tiene permisos. Causa: PostgREST usa INSERT...RETURNING que aplica
-- la política SELECT. El creator aún no es miembro (eso ocurre justo después),
-- así que RETURNING devuelve 0 filas y PostgREST lo reporta como RLS 42501.
--
-- Solución: añadir creado_por = auth.uid() a la política SELECT.
-- El creador siempre puede ver canales que él mismo creó.

DROP POLICY IF EXISTS "canales_select_miembro" ON canales_chat;

CREATE POLICY "canales_select_miembro" ON canales_chat
  FOR SELECT USING (
    creado_por = auth.uid()
    OR EXISTS (
      SELECT 1 FROM miembros_canal
      WHERE canal_id = canales_chat.id
        AND usuario_id = auth.uid()
    )
    OR es_super_admin_fn()
  );

NOTIFY pgrst, 'reload schema';
