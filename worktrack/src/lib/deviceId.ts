/** Genera un ID estable del dispositivo a partir de características del navegador */
export function getDeviceId(): string {
  const cached = sessionStorage.getItem('wt_device_id')
  if (cached) return cached

  const raw = [
    navigator.userAgent,
    navigator.language,
    screen.width,
    screen.height,
    screen.colorDepth,
    new Date().getTimezoneOffset(),
  ].join('|')

  // Hash simple (djb2) — no criptográfico, solo para fingerprint
  let hash = 5381
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) + hash) ^ raw.charCodeAt(i)
    hash = hash & hash // to 32-bit int
  }
  const id = Math.abs(hash).toString(36)
  sessionStorage.setItem('wt_device_id', id)
  return id
}
