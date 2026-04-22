-- ============================================================
-- Migración 003: Trigger de creación de perfil al registrarse
-- ============================================================
-- Cada vez que un nuevo usuario se registra en Supabase Auth
-- (INSERT en auth.users), este trigger crea automáticamente
-- un registro en la tabla `perfiles`.
--
-- Flujo completo de registro:
--   1. El frontend llama a supabase.auth.signUp({ email, password, options })
--      enviando en options.data: { empresa_id, full_name }
--   2. Supabase inserta en auth.users y dispara este trigger.
--   3. handle_new_user() lee raw_user_meta_data y crea el perfil.
--   4. La Edge Function register-company (si aplica) actualiza
--      empresa_id y rol a 'admin' con service_role.
--
-- Por qué SECURITY DEFINER:
--   El trigger se ejecuta con los permisos del owner (postgres),
--   no del usuario que se está registrando. Esto permite insertar
--   en perfiles aunque el usuario recién creado aún no tenga
--   políticas RLS activas en su sesión.
--
-- Conexiones:
--   - authStore.ts → signUp() llama a supabase.auth.signUp con metadata
--   - authStore.ts → loadProfile() lee el perfil creado por este trigger
--   - Edge Function register-company → actualiza empresa_id y rol
-- ============================================================

CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa_id UUID;
  v_nombre_completo TEXT;
BEGIN
  -- Extraer empresa_id del metadata enviado por el frontend al registrarse.
  -- raw_user_meta_data es el campo JSONB de auth.users que almacena los
  -- datos adicionales pasados en supabase.auth.signUp({ options: { data: {} } }).
  -- Si viene vacío o no es un UUID válido, el CAST retorna NULL.
  v_empresa_id := (NEW.raw_user_meta_data->>'empresa_id')::UUID;

  -- Construir el nombre completo con prioridad:
  --   1. full_name del metadata si no está vacío
  --   2. Parte local del email (antes del @) como fallback
  -- NULLIF elimina strings vacíos "", TRIM elimina espacios en blanco.
  v_nombre_completo := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(NEW.email, '@', 1)
  );

  -- Caso 1: el usuario se registra con una empresa existente válida.
  -- Solo se crea el perfil si empresa_id no es NULL y la empresa existe en la BD.
  -- La Edge Function register-company puede actualizar rol a 'admin' después.
  IF v_empresa_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM empresas WHERE id = v_empresa_id
  ) THEN
    INSERT INTO perfiles (id, empresa_id, nombre_completo, rol)
    VALUES (NEW.id, v_empresa_id, v_nombre_completo, 'empleado')
    ON CONFLICT (id) DO NOTHING;
    -- ON CONFLICT DO NOTHING: evita error si el trigger se llama dos veces
    -- (por ejemplo, en un reintento de creación de usuario).

  ELSE
    -- Caso 2: el usuario se registra sin empresa válida (nuevo admin creando empresa).
    -- Se inserta un perfil placeholder con un empresa_id inválido.
    -- La Edge Function register-company detectará este estado y:
    --   1. Creará la empresa (INSERT en empresas)
    --   2. Actualizará perfiles.empresa_id al UUID real
    --   3. Actualizará perfiles.rol a 'admin'
    -- El UUID '00000000-0000-0000-0000-000000000000' no es una FK válida,
    -- pero la constraint de FK en perfiles.empresa_id tiene ON DELETE CASCADE
    -- (no RESTRICT), por lo que no bloquea este INSERT temporal.
    -- NOTA: si la Edge Function falla, el perfil queda en estado inválido;
    -- el frontend detecta empresa_id = '000...' y redirige a onboarding.
    INSERT INTO perfiles (id, empresa_id, nombre_completo, rol)
    VALUES (
      NEW.id,
      '00000000-0000-0000-0000-000000000000'::UUID,
      v_nombre_completo,
      'empleado'
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN NEW;

EXCEPTION
  WHEN OTHERS THEN
    -- Si la creación del perfil falla por cualquier razón, NO bloqueamos
    -- el registro del usuario en auth.users. El usuario puede volver a intentar
    -- completar su perfil, o la Edge Function lo detectará y corregirá.
    -- Se registra un WARNING en los logs de PostgreSQL para debugging.
    RAISE WARNING 'handle_new_user: error al crear perfil para usuario %. Error: % (SQLSTATE: %)',
      NEW.id, SQLERRM, SQLSTATE;
    RETURN NEW;
END;
$$;

-- Registrar el trigger en la tabla auth.users de Supabase.
-- DROP IF EXISTS permite re-ejecutar esta migración sin error si ya existe.
-- AFTER INSERT: el trigger se ejecuta después de que auth.users tiene el nuevo registro,
-- para que las FK (perfiles.id → auth.users.id) sean válidas.
-- FOR EACH ROW: se ejecuta una vez por cada usuario registrado.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();
