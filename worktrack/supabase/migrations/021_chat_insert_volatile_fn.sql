-- Fix definitivo para INSERT RLS en canales_chat.
--
-- Problema con migración 020: las subqueries directas sobre perfiles
-- se evalúan bajo el RLS de perfiles, lo que puede retornar NULL si
-- el planner las evalúa fuera del contexto de auth.
--
-- Solución: función VOLATILE SECURITY DEFINER.
--   - VOLATILE: nunca se cachea (ni por planner ni por sesión).
--   - SECURITY DEFINER: lee perfiles sin que le aplique el RLS,
--     igual que empresa_id_auth() y rol_auth() — pero con VOLATILE.
--   - SET search_path = public: evita problemas de schema injection.

CREATE OR REPLACE FUNCTION puede_crear_canal(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa_id uuid;
  v_rol        text;
  v_super      boolean;
BEGIN
  SELECT empresa_id, rol::text, COALESCE(es_super_admin, false)
    INTO v_empresa_id, v_rol, v_super
    FROM perfiles
   WHERE id = auth.uid()
   LIMIT 1;

  RETURN (
    auth.uid() IS NOT NULL
    AND (
      (v_empresa_id = p_empresa_id AND v_rol IN ('admin', 'supervisor'))
      OR v_super = true
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION puede_crear_canal(uuid) TO authenticated;

-- Reemplazar política INSERT con la nueva función VOLATILE
DROP POLICY IF EXISTS "canales_insert_empresa" ON canales_chat;

CREATE POLICY "canales_insert_empresa" ON canales_chat
  FOR INSERT WITH CHECK (puede_crear_canal(empresa_id));

NOTIFY pgrst, 'reload schema';
