-- RPC que limpia debe_cambiar_clave del usuario autenticado.
-- SECURITY DEFINER para evitar que RLS bloquee la operación.
CREATE OR REPLACE FUNCTION clear_debe_cambiar_clave()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE perfiles
  SET debe_cambiar_clave = false
  WHERE id = auth.uid();
END;
$$;

-- Solo el propio usuario puede invocar esta función
REVOKE ALL ON FUNCTION clear_debe_cambiar_clave() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION clear_debe_cambiar_clave() TO authenticated;
