/**
 * deviceInfo.ts
 * -------------
 * Detecta y formatea información del entorno del cliente:
 * navegador, sistema operativo, tipo de dispositivo y plataforma.
 * Se usa en registrarAuditoria() para enriquecer cada entrada
 * del registro de auditoría con contexto técnico.
 */

export interface DeviceInfo {
  navegador:         string
  sistema_operativo: string
  tipo_dispositivo:  string   // 'Computador' | 'Tablet' | 'Móvil'
  plataforma:        string   // 'Web' | 'iOS' | 'Android'
  user_agent:        string
}

/** Extrae el nombre y versión mayor del navegador desde el user-agent */
function detectBrowser(ua: string): string {
  // El orden importa: Edge y OPR deben ir antes que Chrome
  if (/Edg\//i.test(ua)) {
    const m = ua.match(/Edg\/([\d]+)/)
    return `Edge ${m?.[1] ?? ''}`
  }
  if (/OPR\//i.test(ua)) {
    const m = ua.match(/OPR\/([\d]+)/)
    return `Opera ${m?.[1] ?? ''}`
  }
  if (/SamsungBrowser\//i.test(ua)) {
    const m = ua.match(/SamsungBrowser\/([\d]+)/)
    return `Samsung Browser ${m?.[1] ?? ''}`
  }
  if (/Chrome\//i.test(ua)) {
    const m = ua.match(/Chrome\/([\d]+)/)
    return `Chrome ${m?.[1] ?? ''}`
  }
  if (/Firefox\//i.test(ua)) {
    const m = ua.match(/Firefox\/([\d]+)/)
    return `Firefox ${m?.[1] ?? ''}`
  }
  if (/Safari\//i.test(ua) && /Version\//i.test(ua)) {
    const m = ua.match(/Version\/([\d]+)/)
    return `Safari ${m?.[1] ?? ''}`
  }
  return 'Navegador desconocido'
}

/** Detecta el sistema operativo desde el user-agent */
function detectOS(ua: string): string {
  if (/Windows NT 10\.0/i.test(ua)) return 'Windows 10/11'
  if (/Windows NT 6\.3/i.test(ua))  return 'Windows 8.1'
  if (/Windows NT 6\.1/i.test(ua))  return 'Windows 7'
  if (/Windows/i.test(ua))          return 'Windows'
  if (/Android/i.test(ua)) {
    const m = ua.match(/Android ([\d.]+)/)
    return `Android ${m?.[1] ?? ''}`.trim()
  }
  if (/iPhone OS|CPU OS/i.test(ua)) {
    const m = ua.match(/OS ([\d_]+)/)
    return `iOS ${(m?.[1] ?? '').replace(/_/g, '.')}`.trim()
  }
  if (/Mac OS X/i.test(ua)) {
    const m = ua.match(/Mac OS X ([\d_]+)/)
    return `macOS ${(m?.[1] ?? '').replace(/_/g, '.')}`.trim()
  }
  if (/Linux/i.test(ua)) return 'Linux'
  if (/CrOS/i.test(ua))  return 'Chrome OS'
  return 'SO desconocido'
}

/**
 * Recopila información del entorno actual del navegador.
 * Nunca lanza excepciones — devuelve 'desconocido' si algo falla.
 */
export function getDeviceInfo(): DeviceInfo {
  try {
    const ua = navigator.userAgent

    const isMobile = /Mobi|Android|iPhone|iPod/i.test(ua) && !/iPad/i.test(ua)
    const isTablet  = /iPad|Tablet/i.test(ua) ||
      (/Android/i.test(ua) && !/Mobi/i.test(ua))

    const tipo_dispositivo = isTablet ? 'Tablet' : isMobile ? 'Móvil' : 'Computador'

    // Plataforma: detectar si está en Capacitor (mobile wrapper)
    const isCapacitorIOS     = /iPhone|iPad|iPod/i.test(ua)
    const isCapacitorAndroid = /Android/i.test(ua) && !/Chrome/i.test(ua)
    const plataforma =
      isCapacitorIOS     ? 'iOS' :
      isCapacitorAndroid ? 'Android' :
      'Web'

    return {
      navegador:         detectBrowser(ua),
      sistema_operativo: detectOS(ua),
      tipo_dispositivo,
      plataforma,
      user_agent:        ua,
    }
  } catch {
    return {
      navegador:         'desconocido',
      sistema_operativo: 'desconocido',
      tipo_dispositivo:  'desconocido',
      plataforma:        'Web',
      user_agent:        '',
    }
  }
}

/** Devuelve un emoji representativo del tipo de dispositivo */
export function deviceIcon(tipo: string): string {
  if (tipo === 'Móvil')  return '📱'
  if (tipo === 'Tablet') return '📟'
  return '💻'
}

/** Devuelve un emoji representativo del navegador */
export function browserIcon(nav: string): string {
  if (nav.startsWith('Chrome'))          return '🌐'
  if (nav.startsWith('Firefox'))         return '🦊'
  if (nav.startsWith('Safari'))          return '🧭'
  if (nav.startsWith('Edge'))            return '🔵'
  if (nav.startsWith('Opera'))           return '🎭'
  if (nav.startsWith('Samsung'))         return '📱'
  return '🌐'
}
