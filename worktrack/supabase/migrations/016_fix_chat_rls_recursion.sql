-- Fix: infinite recursion en RLS de miembros_canal.
--
-- Causa: "miembros_canal_select" usaba
--   canal_id IN (SELECT canal_id FROM miembros_canal WHERE usuario_id = auth.uid())
-- que consulta miembros_canal para decidir quién puede ver miembros_canal → bucle.
--
-- Solución: función SECURITY DEFINER que verifica membresía sin disparar RLS,
-- usada como helper en todas las políticas de chat.

CREATE OR REPLACE FUNCTION es_miembro_canal(p_canal_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM miembros_canal
    WHERE canal_id = p_canal_id AND usuario_id = auth.uid()
  );
$$;

-- Reemplazar política recursiva de miembros_canal
DROP POLICY IF EXISTS "miembros_canal_select" ON miembros_canal;
CREATE POLICY "miembros_canal_select" ON miembros_canal
  FOR SELECT USING (es_miembro_canal(canal_id));

-- Reemplazar política de canales_chat para usar la misma función
DROP POLICY IF EXISTS "canales_select_miembro" ON canales_chat;
CREATE POLICY "canales_select_miembro" ON canales_chat
  FOR SELECT USING (es_miembro_canal(id));

-- Reemplazar políticas de mensajes para consistencia
DROP POLICY IF EXISTS "mensajes_select_miembro" ON mensajes;
CREATE POLICY "mensajes_select_miembro" ON mensajes
  FOR SELECT USING (es_miembro_canal(canal_id));

DROP POLICY IF EXISTS "mensajes_insert_miembro" ON mensajes;
CREATE POLICY "mensajes_insert_miembro" ON mensajes
  FOR INSERT WITH CHECK (
    enviado_por = auth.uid()
    AND es_miembro_canal(canal_id)
  );
