-- ============================================================
-- Migración 013: Flag de cambio obligatorio de contraseña
-- ============================================================
-- Cuando el super admin resetea la clave de un usuario, esta
-- columna se marca true. Al iniciar sesión, el app redirige al
-- usuario a /change-password antes de permitirle acceder a nada.
-- El flag se borra a false cuando el usuario cambia su clave.
-- ============================================================

ALTER TABLE perfiles
  ADD COLUMN IF NOT EXISTS debe_cambiar_clave boolean NOT NULL DEFAULT false;
