-- Renombra "Auditoría" → "Correcciones" en pantallas_json del rol admin
-- para diferenciarlo de la Auditoría del superadmin (/superadmin/auditoria).

UPDATE configuracion_roles
SET pantallas_json = (
  SELECT jsonb_agg(
    CASE
      WHEN p->>'ruta' = '/admin/corrections'
      THEN jsonb_set(p, '{nombre}', '"Correcciones"')
      ELSE p
    END
  )
  FROM jsonb_array_elements(pantallas_json) AS p
)
WHERE rol = 'admin';
