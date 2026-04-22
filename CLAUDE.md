# WorkTrack — Control de horarios y comunicación empresarial

## Descripción del proyecto
Aplicativo SaaS multi-tenant para control de asistencia (fichajes con anti-fraude), seguimiento de actividades del personal y comunicación privada interna. Funciona en web y móvil (iOS/Android) desde una sola base de código.

## Stack tecnológico
- **Frontend/Web**: React 18 + TypeScript + TailwindCSS + Vite
- **Mobile**: Capacitor 6 (iOS + Android, misma codebase React)
- **Backend**: Supabase (Auth, PostgreSQL + RLS, Realtime, Storage, Edge Functions)
- **Hosting web**: Vercel (free tier → Pro si escala)
- **Geolocalización**: @capacitor/geolocation
- **Biometría**: @aparajita/capacitor-biometric-auth
- **Estado global**: Zustand
- **Formularios**: React Hook Form + Zod
- **Tablas/reportes**: TanStack Table + react-pdf
- **Testing**: Vitest + Playwright
- **CI/CD**: GitHub Actions → Vercel auto-deploy

## Estructura del proyecto
```
worktrack/
├── src/
│   ├── components/        # Componentes UI reutilizables
│   │   ├── ui/            # Primitivos (Button, Input, Modal, etc.)
│   │   ├── attendance/    # Componentes de fichaje
│   │   ├── chat/          # Componentes de mensajería
│   │   └── reports/       # Componentes de reportes
│   ├── pages/             # Páginas por rol
│   │   ├── admin/
│   │   ├── supervisor/
│   │   └── employee/
│   ├── hooks/             # Custom hooks (useAttendance, useChat, useGeofence)
│   ├── stores/            # Zustand stores
│   ├── lib/
│   │   ├── supabase.ts    # Cliente Supabase
│   │   ├── biometric.ts   # Wrapper biometría Capacitor
│   │   ├── geolocation.ts # Wrapper GPS + validación geofence
│   │   └── antifraud.ts   # Lógica validación anti-fraude
│   ├── types/             # TypeScript types globales
│   └── utils/             # Helpers (formatters, validators)
├── supabase/
│   ├── migrations/        # Migraciones SQL ordenadas
│   ├── functions/         # Edge Functions Deno
│   │   ├── check-in/      # Lógica fichaje entrada
│   │   ├── check-out/     # Lógica fichaje salida
│   │   ├── generate-report/ # Generación reportes PDF
│   │   └── send-alert/    # Alertas tardanzas/ausencias
│   └── seed.sql           # Datos iniciales
├── capacitor.config.ts
├── android/
├── ios/
└── .env.local             # NUNCA commitear
```

## Modelo de datos principal (Supabase PostgreSQL)

### Tablas core
```sql
-- Multi-tenant: cada empresa es un tenant
companies (id, name, settings jsonb, subscription_plan, created_at)

-- Usuarios con roles
profiles (id, company_id, full_name, role [admin|supervisor|employee], 
          department_id, avatar_url, is_active, device_fingerprint)

-- Geofences configurables por admin
geofences (id, company_id, name, lat, lng, radius_meters, is_active)

-- Fichajes (núcleo anti-fraude)
attendance_logs (
  id, employee_id, company_id,
  type [check_in|check_out],
  server_timestamp timestamptz DEFAULT now(),  -- generado por servidor, NO editable
  client_timestamp timestamptz,               -- reportado por dispositivo
  lat, lng, accuracy_meters,
  geofence_id, inside_geofence boolean,
  biometric_verified boolean,
  ip_address inet,
  device_id text,
  user_agent text,
  fraud_score smallint,                       -- 0-100, calculado por Edge Function
  notes text
)

-- Actividades (¿qué están haciendo?)
activity_logs (id, employee_id, company_id, description, started_at, ended_at, category)

-- Chat
chat_channels (id, company_id, name, type [direct|group|announcement], created_by)
channel_members (channel_id, user_id, role [admin|member])
messages (id, channel_id, sender_id, content, type [text|file|image], 
          is_deleted, created_at, read_by uuid[])

-- Turnos
shifts (id, company_id, name, start_time, end_time, tolerance_minutes, days_of_week)
employee_shifts (employee_id, shift_id, effective_from, effective_to)
```

### Reglas RLS críticas (Row Level Security)
- Un empleado SOLO ve sus propios attendance_logs
- Un supervisor SOLO ve logs de empleados en su departamento
- Admin ve todo su company_id — nunca datos de otra empresa
- Los mensajes del chat solo son visibles para miembros del canal
- NADIE puede UPDATE/DELETE en attendance_logs — solo INSERT (audit trail inmutable)

## Lógica anti-fraude (prioridad máxima)

### Reglas de validación en Edge Function `check-in`
```typescript
// 1. Timestamp: siempre usar server-side, ignorar client timestamp
// 2. GPS: validar que lat/lng esté dentro del geofence configurado
// 3. Biometría: el token biométrico debe estar verificado antes de llamar la API
// 4. Device fingerprint: alertar si el mismo usuario ficha desde dispositivo diferente
// 5. Velocidad imposible: si el último check-out fue hace 2 min en otra ciudad → fraude
// 6. Duplicate check: no permitir doble check-in sin check-out previo
// 7. Calcular fraud_score 0-100 y guardar en el registro
```

### Campos inmutables
- `server_timestamp` tiene DEFAULT now() y el RLS bloquea cualquier UPDATE
- Toda modificación manual por admin queda en tabla `attendance_corrections` con auditoría

## Roles y permisos

### Super Admin (plataforma)
- CRUD de companies
- Ver métricas globales
- Gestionar suscripciones

### Admin empresa
- CRUD empleados, departamentos, turnos
- Configurar geofences (radio, nombre, activar/desactivar)
- Dashboard tiempo real (quién está, qué hace, alertas)
- Aprobar correcciones de fichaje con nota obligatoria
- Exportar reportes PDF y Excel
- Configurar tolerancias de tardanza
- Gestionar canales de chat
- Ver todos los mensajes de la empresa

### Supervisor
- Ver asistencia de su departamento en tiempo real
- Aprobar/rechazar fichajes con incidencia
- Asignar y supervisar actividades
- Chat con su equipo
- Reportes de su área

### Empleado
- Fichar entrada/salida (requiere biometría + GPS)
- Registrar actividad actual
- Ver su propio historial de asistencia y horas
- Chat con supervisor y compañeros en canales donde está invitado
- Ver notificaciones de turnos y mensajes

## Convenciones de código

### TypeScript
- Strict mode activado siempre
- Todos los tipos de Supabase generados con `supabase gen types typescript`
- No usar `any` — usar `unknown` y hacer type guard
- Zod para validar TODO lo que viene del usuario

### Componentes React
- Functional components con hooks
- Props tipadas con interfaces explícitas
- No prop drilling más de 2 niveles → usar Zustand o Context
- Componentes de UI en `src/components/ui/` son puros (sin lógica de negocio)

### Supabase
- NUNCA exponer la service_role key en el frontend
- Usar el cliente anon con RLS — si RLS está bien configurado, es suficiente
- Todas las operaciones sensibles (fichajes, reportes) van por Edge Functions
- Usar supabase.rpc() para funciones PostgreSQL cuando sea más eficiente

### Seguridad
- Variables de entorno en .env.local (nunca en git)
- JWT tokens con expiración corta (1h) + refresh tokens
- Rate limiting en Edge Functions (max 1 check-in por minuto por usuario)
- Sanitizar todos los inputs antes de insertar en DB
- CORS configurado solo para dominios propios

### Estilos
- TailwindCSS utility-first
- No usar estilos inline salvo casos excepcionales
- Paleta de colores definida en tailwind.config.ts (no hardcodear colores)
- Mobile-first: diseñar primero para pantalla pequeña

### Capacitor (mobile)
- Pedir permisos de GPS y biometría en onboarding, no en el momento del fichaje
- Manejar el caso de GPS no disponible con mensaje claro
- El fichaje offline NO está permitido — mostrar error claro si no hay internet
- Probar en dispositivo físico, no solo emulador (biometría no funciona en emulador)

## Comandos frecuentes
```bash
# Desarrollo
npm run dev                    # Web en localhost:5173
npx supabase start             # Backend local
npx supabase db reset          # Reset DB + seed

# Mobile
npx cap sync                   # Sincronizar web → native
npx cap run android            # Correr en Android
npx cap run ios                # Correr en iOS (requiere Mac)

# Supabase
npx supabase gen types typescript --local > src/types/supabase.ts
npx supabase migration new nombre_migracion
npx supabase functions serve check-in --env-file .env.local

# Deploy
npm run build && npx cap sync  # Build completo
# Vercel deploy es automático al hacer push a main
```

## Variables de entorno requeridas
```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=     # Solo en Edge Functions, nunca en frontend
VITE_APP_URL=
```

## Roadmap de desarrollo (orden recomendado)
1. Setup inicial: Supabase proyecto + migraciones base + auth
2. Módulo de fichaje web (sin biometría primero)
3. Anti-fraude: geofence + server timestamp + fraud_score
4. Dashboard admin tiempo real
5. Chat interno con Supabase Realtime
6. Integración Capacitor (mobile) + biometría
7. Reportes PDF
8. Notificaciones push (Capacitor Push Notifications)
9. Multi-tenant (segunda empresa en el mismo sistema)
10. Panel de facturación/suscripciones

## Principios de UX
- El fichaje debe ser posible en máximo 3 taps desde que el empleado abre la app
- Los errores de GPS o biometría deben explicar QUÉ hacer, no solo qué falló
- El admin debe ver el estado actual de toda su empresa en una sola pantalla
- Los reportes deben poder descargarse en menos de 5 segundos
- La app debe funcionar correctamente con conexión 3G lenta

## Notas importantes
- El `server_timestamp` en attendance_logs es la fuente de verdad — nunca el reloj del dispositivo
- Toda corrección manual de fichaje debe quedar en `attendance_corrections` con el admin que la hizo, motivo y timestamp
- El chat es privado de empresa — los mensajes NO se comparten entre empresas (RLS garantiza esto)
- Los geofences son opcionales — el admin puede desactivarlos si su personal trabaja remoto
- Guardar siempre el `fraud_score` aunque sea 0 — sirve para auditorías futuras
