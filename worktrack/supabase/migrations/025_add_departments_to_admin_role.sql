-- Agrega la pantalla Departamentos al menú del rol admin
UPDATE configuracion_roles
SET pantallas_json = pantallas_json || '[{"nombre": "Departamentos", "ruta": "/admin/departments", "icono": "🏗️"}]'::jsonb
WHERE rol = 'admin'
  AND pantallas_json::text NOT LIKE '%/admin/departments%';
