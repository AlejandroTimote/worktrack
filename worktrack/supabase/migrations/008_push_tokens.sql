-- ============================================================
-- Migración 008: Tokens de notificaciones push (FCM / APNs / Web Push)
-- ============================================================
-- Paso 8 del roadmap: infraestructura de base de datos para notificaciones push.
--
-- Modelo de datos:
--   Cada usuario puede tener hasta 1 token por plataforma (iOS, Android, Web).
--   UNIQUE(usuario_id, plataforma) lo garantiza: un INSERT ON CONFLICT UPDATE
--   reemplaza el token antiguo con el nuevo cuando el usuario reinicia la app.
--
-- Flujo completo de notificaciones push:
--   1. El usuario abre la app y concede permiso de notificaciones.
--   2. lib/pushNotifications.ts obtiene el token FCM del dispositivo.
--   3. lib/pushNotifications.ts llama a supabase.from('tokens_notificacion').upsert().
--   4. El registro se crea/actualiza en esta tabla; el trigger touch_push_token()
--      actualiza actualizado_en automáticamente.
--   5. Cuando hay un evento (tardanza, mensaje, alerta), la Edge Function send-alert
--      consulta tokens_notificacion WHERE empresa_id = ? para encontrar los tokens de los
--      destinatarios y envía las notificaciones vía FCM v1 HTTP API.
--   6. Al cerrar sesión, AppLayout.tsx llama a removePushToken() que elimina
--      el token de la tabla para evitar notificaciones después del logout.
--
-- Conexiones:
--   - src/lib/pushNotifications.ts         → registra/elimina tokens
--   - src/components/layout/AppLayout.tsx  → llama a registerPushToken() en mount
--   - src/stores/authStore.ts              → llama a removePushToken() en signOut()
--   - supabase/functions/send-alert/       → lee tokens para enviar notificaciones
-- ============================================================

-- ============================================================
-- TABLA: tokens_notificacion
-- Almacena los tokens de notificaciones push activos por usuario/plataforma.
-- ============================================================
CREATE TABLE tokens_notificacion (
  -- Identificador único del registro de token
  id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),

  -- Usuario al que pertenece el token.
  -- Referencia a auth.users (no perfiles) para que funcione incluso si el perfil
  -- tiene algún problema. CASCADE: al eliminar el usuario de auth, se borran sus tokens.
  usuario_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Empresa del usuario (redundante con perfiles.empresa_id pero necesaria para que
  -- la Edge Function send-alert pueda buscar tokens por empresa sin hacer JOINs).
  -- CASCADE: al eliminar la empresa, se borran los tokens de sus usuarios.
  empresa_id    UUID        NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,

  -- Token de registro del dispositivo para notificaciones push.
  -- Para Android/iOS: token FCM generado por Firebase SDK.
  -- Para Web: token de Web Push VAPID generado por el navegador.
  -- Los tokens pueden expirar o cambiar; el cliente debe upsertear un nuevo token
  -- si detecta que el anterior fue invalidado por FCM.
  token         TEXT        NOT NULL,

  -- Plataforma del dispositivo que registró el token:
  --   'android' → token FCM para Android (Firebase Cloud Messaging)
  --   'ios'     → token FCM para iOS vía APNs (también usa FCM)
  --   'web'     → token de Web Push API con clave VAPID
  -- CHECK constraint evita valores inválidos.
  plataforma    TEXT        NOT NULL CHECK (plataforma IN ('ios', 'android', 'web')),

  -- Fecha y hora en que se creó el registro de token por primera vez
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Fecha y hora de la última actualización del token.
  -- Actualizado automáticamente por el trigger trg_touch_push_token.
  -- Útil para detectar tokens sin actualizar mucho tiempo (posiblemente expirados).
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Restricción: solo un token activo por usuario por plataforma.
  -- Si el mismo usuario registra un nuevo token para la misma plataforma,
  -- el UPSERT en pushNotifications.ts actualiza el token existente (ON CONFLICT DO UPDATE).
  UNIQUE(usuario_id, plataforma)
);

-- ============================================================
-- TRIGGER: touch_push_token()
-- Actualiza actualizado_en automáticamente en cada UPDATE de tokens_notificacion.
-- Permite al sistema saber cuándo fue la última vez que se actualizó el token.
-- ============================================================

-- Función del trigger: asigna actualizado_en = now() antes de cada UPDATE.
-- BEFORE UPDATE: se ejecuta antes de que el registro se modifique,
-- permitiendo alterar los valores de NEW antes de persistirlos.
CREATE OR REPLACE FUNCTION touch_push_token()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.actualizado_en = now();
  RETURN NEW;  -- Retornar NEW con actualizado_en modificado
END;
$$;

-- Registrar el trigger en la tabla tokens_notificacion
CREATE TRIGGER trg_touch_push_token
  BEFORE UPDATE ON tokens_notificacion
  FOR EACH ROW EXECUTE FUNCTION touch_push_token();

-- ============================================================
-- RLS: tokens_notificacion
-- Cada usuario solo puede ver y gestionar sus propios tokens.
-- Las Edge Functions (service_role) bypasean RLS y pueden leer
-- todos los tokens de una empresa para enviar notificaciones.
-- ============================================================

ALTER TABLE tokens_notificacion ENABLE ROW LEVEL SECURITY;

-- El usuario puede ver sus propios tokens activos.
-- Útil para depuración en la app; no expone tokens de otros usuarios.
CREATE POLICY "tokens_notificacion_select_own" ON tokens_notificacion
  FOR SELECT USING (usuario_id = auth.uid());

-- El usuario puede registrar su propio token (al abrir la app y conceder permiso).
CREATE POLICY "tokens_notificacion_insert_own" ON tokens_notificacion
  FOR INSERT WITH CHECK (usuario_id = auth.uid());

-- El usuario puede actualizar su propio token (cuando FCM devuelve un token renovado).
CREATE POLICY "tokens_notificacion_update_own" ON tokens_notificacion
  FOR UPDATE USING (usuario_id = auth.uid());

-- El usuario puede eliminar su propio token (al cerrar sesión).
-- Llamado desde authStore.signOut() vía removePushToken() en lib/pushNotifications.ts.
CREATE POLICY "tokens_notificacion_delete_own" ON tokens_notificacion
  FOR DELETE USING (usuario_id = auth.uid());

-- ============================================================
-- ÍNDICES
-- ============================================================

-- Índice para que la Edge Function send-alert encuentre todos los tokens
-- de una empresa por plataforma eficientemente.
-- Query típica: WHERE empresa_id = ? AND plataforma = 'android'
CREATE INDEX idx_tokens_notificacion_empresa ON tokens_notificacion (empresa_id, plataforma);

-- Índice para buscar los tokens del usuario autenticado (para upsert y delete).
-- Query típica: WHERE usuario_id = auth.uid()
CREATE INDEX idx_tokens_notificacion_usuario ON tokens_notificacion (usuario_id);

-- Realtime NO es necesario para esta tabla:
-- La app no necesita saber en tiempo real cuándo cambian sus tokens.
-- Solo la Edge Function la lee, y lo hace con service_role (sin Realtime).
