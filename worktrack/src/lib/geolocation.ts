import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'

export interface GeoPosition {
  lat: number
  lng: number
  accuracy: number
}

export async function requestPermissions(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true
  const result = await Geolocation.requestPermissions()
  return result.location === 'granted' || result.location === 'limited'
}

export async function getCurrentPosition(): Promise<GeoPosition> {
  if (Capacitor.isNativePlatform()) {
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 12_000,
    })
    return {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? 0,
    }
  }

  // Fallback navegador web
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Tu navegador no soporta geolocalización.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      }),
      (err) => {
        if (err.code === GeolocationPositionError.PERMISSION_DENIED) {
          reject(new Error('Permiso de ubicación denegado. Actívalo en la configuración del navegador.'))
        } else if (err.code === GeolocationPositionError.TIMEOUT) {
          reject(new Error('Tiempo de espera agotado. Verifica tu conexión GPS.'))
        } else {
          reject(new Error('No se pudo obtener tu ubicación. Inténtalo de nuevo.'))
        }
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 }
    )
  })
}
