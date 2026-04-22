-- ============================================================
-- Datos iniciales para desarrollo y pruebas
-- Compatible con: Supabase Local (docker) Y Supabase Cloud (SQL Editor)
-- ADVERTENCIA: Solo para entorno de pruebas, nunca datos reales de producción
-- ============================================================

-- Empresa demo
INSERT INTO empresas (id, nombre, configuracion, plan_suscripcion)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Empresa Demo S.A.',
  '{"timezone": "Europe/Madrid", "allow_remote": false}',
  'pro'
) ON CONFLICT (id) DO NOTHING;

-- Departamentos demo
INSERT INTO departamentos (id, empresa_id, nombre)
VALUES
  ('00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000001', 'Tecnología'),
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'Ventas'),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000001', 'Recursos Humanos')
ON CONFLICT (id) DO NOTHING;

-- Zona GPS demo (oficina central — Madrid)
INSERT INTO zonas_gps (empresa_id, nombre, latitud, longitud, radio_metros, activo)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Oficina Central',
  40.4168,
  -3.7038,
  300,
  true
) ON CONFLICT DO NOTHING;

-- Turno estándar
INSERT INTO turnos (id, empresa_id, nombre, hora_inicio, hora_fin, tolerancia_minutos, dias_semana)
VALUES (
  '00000000-0000-0000-0000-000000000020',
  '00000000-0000-0000-0000-000000000001',
  'Jornada Completa',
  '09:00',
  '18:00',
  15,
  ARRAY[1, 2, 3, 4, 5]
) ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- USUARIOS DE PRUEBA
-- Contraseña de todos: Test1234!
-- Excepto super admin: SuperAdmin1234!
-- instance_id = '00000000-0000-0000-0000-000000000000' es requerido
-- por Supabase Cloud para todos los usuarios de auth.users
-- ============================================================

-- ── SUPER ADMIN (dueño de la plataforma WorkTrack) ──────────
-- Solo existe uno. Accede a /superadmin desde donde gestiona
-- todas las empresas y puede crear nuevas.
INSERT INTO auth.users (
  instance_id, id, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
) VALUES (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-0000-0000-000000000099',
  'superadmin@worktrack.app',
  crypt('SuperAdmin1234!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Super Admin WorkTrack"}',
  now(), now(), 'authenticated', 'authenticated'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO perfiles (id, empresa_id, nombre_completo, rol, es_super_admin)
VALUES (
  '00000000-0000-0000-0000-000000000099',
  '00000000-0000-0000-0000-000000000001',
  'Super Admin WorkTrack',
  'admin',
  true
) ON CONFLICT (id) DO NOTHING;

-- ── ADMIN DE EMPRESA ─────────────────────────────────────────
-- Gestiona la empresa demo: crea turnos, zonas GPS,
-- invita empleados y supervisores desde la pantalla "Empleados".
INSERT INTO auth.users (
  instance_id, id, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
) VALUES (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-0000-0001-000000000001',
  'admin@demo.com',
  crypt('Test1234!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Admin Demo"}',
  now(), now(), 'authenticated', 'authenticated'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO perfiles (id, empresa_id, nombre_completo, rol)
VALUES (
  '00000000-0000-0000-0001-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'Admin Demo',
  'admin'
) ON CONFLICT (id) DO NOTHING;

-- ── SUPERVISOR ───────────────────────────────────────────────
-- Supervisa el departamento de Tecnología.
-- Ve asistencia y alertas de sus empleados asignados.
INSERT INTO auth.users (
  instance_id, id, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
) VALUES (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-0000-0001-000000000002',
  'supervisor@demo.com',
  crypt('Test1234!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Supervisor Demo"}',
  now(), now(), 'authenticated', 'authenticated'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO perfiles (id, empresa_id, nombre_completo, rol, departamento_id)
VALUES (
  '00000000-0000-0000-0001-000000000002',
  '00000000-0000-0000-0000-000000000001',
  'Supervisor Demo',
  'supervisor',
  '00000000-0000-0000-0000-000000000010'
) ON CONFLICT (id) DO NOTHING;

UPDATE departamentos
SET supervisor_id = '00000000-0000-0000-0001-000000000002'
WHERE id = '00000000-0000-0000-0000-000000000010';

-- ── EMPLEADO ─────────────────────────────────────────────────
-- Puede fichar entrada/salida y ver su historial.
-- Tiene turno asignado (Jornada Completa, Lun-Vie 09:00-18:00).
INSERT INTO auth.users (
  instance_id, id, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud
) VALUES (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-0000-0001-000000000003',
  'empleado@demo.com',
  crypt('Test1234!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Empleado Demo"}',
  now(), now(), 'authenticated', 'authenticated'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO perfiles (id, empresa_id, nombre_completo, rol, departamento_id)
VALUES (
  '00000000-0000-0000-0001-000000000003',
  '00000000-0000-0000-0000-000000000001',
  'Empleado Demo',
  'empleado',
  '00000000-0000-0000-0000-000000000010'
) ON CONFLICT (id) DO NOTHING;

-- Asignar turno al empleado
INSERT INTO turnos_empleados (empleado_id, turno_id, vigente_desde)
VALUES (
  '00000000-0000-0000-0001-000000000003',
  '00000000-0000-0000-0000-000000000020',
  CURRENT_DATE
) ON CONFLICT DO NOTHING;

-- ============================================================
-- IDENTIDADES DE AUTH
-- Requerido en Supabase moderno: sin este insert el login falla
-- con "Database error querying schema" aunque el usuario exista.
-- Cada usuario necesita una entrada en auth.identities con
-- provider='email' para poder autenticarse con email/contraseña.
-- ============================================================
INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
VALUES
  (
    '00000000-0000-0000-0000-000000000099',
    '00000000-0000-0000-0000-000000000099',
    '{"sub":"00000000-0000-0000-0000-000000000099","email":"superadmin@worktrack.app"}',
    'email', '00000000-0000-0000-0000-000000000099',
    now(), now(), now()
  ),
  (
    '00000000-0000-0000-0001-000000000001',
    '00000000-0000-0000-0001-000000000001',
    '{"sub":"00000000-0000-0000-0001-000000000001","email":"admin@demo.com"}',
    'email', '00000000-0000-0000-0001-000000000001',
    now(), now(), now()
  ),
  (
    '00000000-0000-0000-0001-000000000002',
    '00000000-0000-0000-0001-000000000002',
    '{"sub":"00000000-0000-0000-0001-000000000002","email":"supervisor@demo.com"}',
    'email', '00000000-0000-0000-0001-000000000002',
    now(), now(), now()
  ),
  (
    '00000000-0000-0000-0001-000000000003',
    '00000000-0000-0000-0001-000000000003',
    '{"sub":"00000000-0000-0000-0001-000000000003","email":"empleado@demo.com"}',
    'email', '00000000-0000-0000-0001-000000000003',
    now(), now(), now()
  )
ON CONFLICT (id) DO NOTHING;
