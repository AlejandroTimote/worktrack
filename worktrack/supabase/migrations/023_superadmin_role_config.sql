-- Agrega fila 'superadmin' a configuracion_roles para que sea configurable
-- desde RolesPage igual que admin/supervisor/empleado.

INSERT INTO configuracion_roles (rol, etiqueta, descripcion, color, pantallas_json)
VALUES (
  'superadmin',
  'Super Admin',
  'Administrador de la plataforma WorkTrack: empresas, planes, usuarios y auditoría global.',
  'yellow',
  '[
    {"nombre":"Plataforma",  "ruta":"/superadmin",           "icono":"▦"},
    {"nombre":"Empresas",    "ruta":"/superadmin/companies",  "icono":"🏢"},
    {"nombre":"Planes",      "ruta":"/superadmin/planes",     "icono":"💳"},
    {"nombre":"Usuarios",    "ruta":"/superadmin/users",      "icono":"👥"},
    {"nombre":"Roles",       "ruta":"/superadmin/roles",      "icono":"🔑"},
    {"nombre":"Auditoría",   "ruta":"/superadmin/auditoria",  "icono":"📋"}
  ]'::jsonb
)
ON CONFLICT (rol) DO NOTHING;

NOTIFY pgrst, 'reload schema';
