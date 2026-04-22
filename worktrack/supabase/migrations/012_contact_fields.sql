-- ============================================================
-- Migración 012: Campos de contacto en empresas y perfiles
-- ============================================================
-- Añade correo y telefono a empresas para datos de contacto
-- empresarial, y telefono a perfiles para datos personales.
-- El correo de perfiles se lee directamente de auth.users.email.
-- ============================================================

ALTER TABLE empresas
  ADD COLUMN IF NOT EXISTS correo   text,
  ADD COLUMN IF NOT EXISTS telefono text;

ALTER TABLE perfiles
  ADD COLUMN IF NOT EXISTS telefono text;
