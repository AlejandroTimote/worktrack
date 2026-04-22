-- get_active_shift: devolver TODOS los turnos vigentes del día, no solo el primero.
--
-- Problema: LIMIT 1 hacía que con dos turnos asignados se comprobara solo el
-- primero encontrado. Si ese turno no cubre el horario actual, el fichaje se
-- rechazaba aunque el segundo turno sí lo cubriera.
--
-- La Edge Function check-in ahora itera todos los turnos y acepta si ALGUNO
-- tiene una ventana activa en el momento del fichaje.

CREATE OR REPLACE FUNCTION get_active_shift(p_empleado_id UUID, p_fecha DATE)
RETURNS TABLE(
  turno_id           UUID,
  nombre_turno       TEXT,
  hora_inicio        TIME,
  hora_fin           TIME,
  tolerancia_minutos INTEGER,
  dias_semana        SMALLINT[]
)
LANGUAGE SQL STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    t.id,
    t.nombre,
    t.hora_inicio,
    t.hora_fin,
    t.tolerancia_minutos,
    t.dias_semana
  FROM turnos_empleados te
  JOIN turnos t ON t.id = te.turno_id
  WHERE te.empleado_id = p_empleado_id
    AND te.vigente_desde <= p_fecha
    AND (te.vigente_hasta IS NULL OR te.vigente_hasta >= p_fecha)
  ORDER BY t.hora_inicio ASC;  -- Todos los turnos vigentes, ordenados por hora inicio
$$;
