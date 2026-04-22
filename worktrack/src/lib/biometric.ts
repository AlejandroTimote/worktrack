import { Capacitor } from '@capacitor/core'
import {
  BiometricAuth,
  BiometryType,
} from '@aparajita/capacitor-biometric-auth'

export interface BiometricStatus {
  available: boolean
  type: string
}

export async function checkBiometricAvailability(): Promise<BiometricStatus> {
  if (!Capacitor.isNativePlatform()) {
    return { available: false, type: 'none' }
  }
  try {
    const result = await BiometricAuth.checkBiometry()
    const typeLabel: Record<number, string> = {
      [BiometryType.none]: 'none',
      [BiometryType.touchId]: 'Touch ID',
      [BiometryType.faceId]: 'Face ID',
      [BiometryType.fingerprintAuthentication]: 'Huella dactilar',
      [BiometryType.faceAuthentication]: 'Reconocimiento facial',
      [BiometryType.irisAuthentication]: 'Iris',
    }
    return {
      available: result.isAvailable,
      type: typeLabel[result.biometryType] ?? 'biométrico',
    }
  } catch {
    return { available: false, type: 'none' }
  }
}

/**
 * Solicita autenticación biométrica.
 * En web: retorna true directamente (no disponible).
 * En nativo: lanza excepción si el usuario cancela o falla.
 */
export async function authenticate(reason = 'Verificar identidad para fichar'): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true

  const { available } = await checkBiometricAvailability()
  if (!available) return true // dispositivo sin biometría configurada

  await BiometricAuth.authenticate({
    reason,
    cancelTitle: 'Cancelar',
    iosFallbackTitle: 'Usar contraseña',
    androidTitle: 'Verificación requerida',
    androidSubtitle: 'WorkTrack necesita confirmar tu identidad',
    androidConfirmationRequired: false,
  })

  return true
}
