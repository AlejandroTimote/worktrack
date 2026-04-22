-- Asegura permisos de ejecución correctos en es_miembro_canal
-- y notifica a PostgREST que recargue el schema cache.

GRANT EXECUTE ON FUNCTION es_miembro_canal(uuid) TO authenticated, anon, service_role;

-- Fuerza recarga del schema cache de PostgREST
NOTIFY pgrst, 'reload schema';
