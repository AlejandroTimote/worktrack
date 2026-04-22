-- ============================================================
-- Migración 014: Email en perfiles + metadatos en auditoría
-- ============================================================
-- 1. Agrega columna email a perfiles y la rellena desde auth.users.
--    El trigger on_auth_user_created se actualiza para copiar el
--    email automáticamente en futuros registros.
-- 2. Agrega columna metadatos JSONB a registros_auditoria para
--    almacenar contexto técnico: browser, SO, dispositivo, IP.
-- ============================================================

-- 1. Email en perfiles
ALTER TABLE perfiles ADD COLUMN IF NOT EXISTS email text;

-- Rellenar los registros existentes desde auth.users
UPDATE perfiles p
SET email = u.email
FROM auth.users u
WHERE p.id = u.id AND p.email IS NULL;

-- Trigger para copiar email en nuevas altas automáticas
CREATE OR REPLACE FUNCTION sync_perfil_email()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  UPDATE perfiles SET email = NEW.email WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_perfil_email ON auth.users;
CREATE TRIGGER trg_sync_perfil_email
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION sync_perfil_email();

-- 2. Metadatos técnicos en auditoría
ALTER TABLE registros_auditoria
  ADD COLUMN IF NOT EXISTS metadatos jsonb NOT NULL DEFAULT '{}';
