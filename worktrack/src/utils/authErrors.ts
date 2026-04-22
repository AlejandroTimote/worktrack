const SUPABASE_ERROR_MAP: Record<string, string> = {
  'Invalid login credentials':                'Email o contraseña incorrectos.',
  'invalid_credentials':                      'Email o contraseña incorrectos.',
  'Email not confirmed':                      'Debes confirmar tu email antes de entrar. Revisa tu bandeja de entrada.',
  'User already registered':                  'Ya existe una cuenta con ese email.',
  'Password should be at least 6 characters': 'La contraseña debe tener al menos 6 caracteres.',
  'Email rate limit exceeded':                'Demasiados intentos. Espera unos minutos.',
  'over_email_send_rate_limit':               'Demasiados correos enviados. Espera unos minutos.',
  'Database error querying schema':           'Error interno de base de datos. Contacta al soporte técnico. [schema]',
  'unexpected_failure':                       'Error interno del servidor. Inténtalo de nuevo.',
}

export function parseAuthError(error: unknown): string {
  if (!error) return 'Error desconocido.'

  const msg = error instanceof Error ? error.message : String(error)

  // Log completo en consola para debugging
  console.error('[WorkTrack Auth Error]', {
    message: msg,
    raw: error,
    timestamp: new Date().toISOString(),
  })

  for (const [key, translation] of Object.entries(SUPABASE_ERROR_MAP)) {
    if (msg.toLowerCase().includes(key.toLowerCase())) return translation
  }

  return `Error: ${msg || 'Ocurrió un error inesperado. Inténtalo de nuevo.'}`
}
