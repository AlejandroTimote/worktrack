// Helpers compartidos entre Edge Functions de fichaje

export interface FraudParams {
  lat: number | null
  lng: number | null
  accuracyMeters: number | null
  clientTimestamp: string | null
  deviceId: string | null
  deviceFingerprint: string | null
  geofences: Array<{ latitud: number; longitud: number; radio_metros: number; id: string }>
  lastLog: { latitud: number | null; longitud: number | null; timestamp_servidor: string } | null
  serverNow: Date
  clientTimezone?: string | null
}

export interface FraudResult {
  score: number
  reasons: string[]
  insideGeofence: boolean | null
  nearestGeofenceId: string | null
  autoBlock: boolean
}

/** Distancia en km entre dos puntos GPS (fórmula haversine) */
export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** Calcula el puntuacion_fraude acumulativo (0-100) con razones detalladas */
export function calcFraudScore(params: FraudParams): FraudResult {
  const {
    lat, lng, accuracyMeters, clientTimestamp,
    deviceId, deviceFingerprint, geofences, lastLog, serverNow,
  } = params

  let score = 0
  const reasons: string[] = []
  let insideGeofence: boolean | null = null
  let nearestGeofenceId: string | null = null

  // A. GPS / geofence (+0 a +30)
  if (geofences.length > 0 && lat !== null && lng !== null) {
    let minDist = Infinity
    let minId = ''
    let minRadius = 0

    for (const g of geofences) {
      const d = haversine(lat, lng, g.latitud, g.longitud) * 1000 // metros
      if (d < minDist) { minDist = d; minId = g.id; minRadius = g.radio_metros }
      if (d <= g.radio_metros) insideGeofence = true
    }

    nearestGeofenceId = minId

    if (insideGeofence === null) {
      insideGeofence = false
      const exceso = Math.round(minDist - minRadius)
      score += 30
      reasons.push(`Fuera del área de trabajo (${exceso} m fuera del límite)`)
    }
  }

  // B. Velocidad imposible (+35)
  if (lastLog?.latitud !== null && lastLog?.longitud !== null && lat !== null && lng !== null && lastLog) {
    const lastLat = lastLog.latitud as number
    const lastLng = lastLog.longitud as number
    const distKm = haversine(lastLat, lastLng, lat, lng)
    const horasDelta = (serverNow.getTime() - new Date(lastLog.timestamp_servidor).getTime()) / 3_600_000

    if (horasDelta > 0 && horasDelta < 4) {
      const velocidad = distKm / horasDelta
      if (velocidad > 900) {
        score += 35
        reasons.push(`Velocidad de desplazamiento imposible (${Math.round(velocidad)} km/h en ${Math.round(horasDelta * 60)} min)`)
      } else if (velocidad > 300) {
        score += 15
        reasons.push(`Desplazamiento muy rápido entre fichajes (${Math.round(velocidad)} km/h)`)
      }
    }
  }

  // C. Dispositivo diferente al registrado (+20)
  if (deviceFingerprint !== null && deviceId !== null && deviceId !== deviceFingerprint) {
    score += 20
    reasons.push('Dispositivo diferente al habitual registrado en la cuenta')
  }

  // D. Desfase de timestamp del cliente (+10)
  if (clientTimestamp) {
    const driftSec = Math.abs(serverNow.getTime() - new Date(clientTimestamp).getTime()) / 1000
    if (driftSec > 300) {
      score += 10
      reasons.push(`Reloj del dispositivo desfasado ${Math.round(driftSec / 60)} minutos respecto al servidor`)
    }
  }

  // E. GPS de baja precisión (+5)
  if (accuracyMeters !== null && accuracyMeters > 500) {
    score += 5
    reasons.push(`Precisión GPS muy baja (${Math.round(accuracyMeters)} m) — posible uso de VPN o GPS falso`)
  }

  const finalScore = Math.min(score, 100)

  // Auto-bloqueo para scores extremos (>= 75): velocidad imposible + fuera geofence simultáneos
  const autoBlock = finalScore >= 75 && reasons.some((r) => r.includes('imposible'))

  return {
    score: finalScore,
    reasons,
    insideGeofence,
    nearestGeofenceId,
    autoBlock,
  }
}

/** Headers CORS — wildcard seguro porque todas las rutas validan JWT */
export function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
}

export function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
  })
}
