import { useEffect, useRef } from 'react'
import type { Database } from '../../types/supabase'

import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// DivIcon personalizado — evita el bug de imágenes rotas de Leaflet en Vite
const PIN_ICON = L.divIcon({
  html: `<div style="
    width:16px;height:16px;
    background:#f59e0b;
    border:3px solid #fff;
    border-radius:50%;
    box-shadow:0 2px 6px rgba(0,0,0,0.45);
  "></div>`,
  className: '',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
})

type Geofence = Database['public']['Tables']['zonas_gps']['Row']

interface GeofenceMapProps {
  geofences: Geofence[]
  /** Lat/lng del nuevo geofence en creación (null si no se está creando) */
  newCenter: { lat: number; lng: number } | null
  /** Radio del nuevo geofence en metros */
  newRadius: number
  /** Se llama al hacer click en el mapa para posicionar un nuevo geofence */
  onMapClick?: (lat: number, lng: number) => void
  /** Si se pasa, el mapa centra en este geofence al montarse */
  focusGeofence?: Geofence | null
}

const COLORS = {
  active: '#2563eb',
  inactive: '#9ca3af',
  new: '#f59e0b',
}

export function GeofenceMap({ geofences, newCenter, newRadius, onMapClick, focusGeofence }: GeofenceMapProps) {
  const mapRef = useRef<HTMLDivElement>(null)
  const leafletMap = useRef<L.Map | null>(null)
  const circlesRef = useRef<L.Circle[]>([])
  const newCircleRef = useRef<L.Circle | null>(null)
  const markerRef = useRef<L.Marker | null>(null)

  // Inicializar mapa una sola vez
  useEffect(() => {
    if (!mapRef.current || leafletMap.current) return

    const defaultCenter: [number, number] = focusGeofence
      ? [focusGeofence.latitud, focusGeofence.longitud]
      : geofences.length > 0
      ? [geofences[0].latitud, geofences[0].longitud]
      : [40.4168, -3.7038] // Madrid por defecto

    const map = L.map(mapRef.current, {
      center: defaultCenter,
      zoom: 15,
      zoomControl: true,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map)

    if (onMapClick) {
      map.on('click', (e: L.LeafletMouseEvent) => {
        onMapClick(e.latlng.lat, e.latlng.lng)
      })
    }

    leafletMap.current = map

    return () => {
      map.remove()
      leafletMap.current = null
    }
  }, [])

  // Actualizar círculos de geofences existentes
  useEffect(() => {
    const map = leafletMap.current
    if (!map) return

    circlesRef.current.forEach((c) => c.remove())
    circlesRef.current = []

    geofences.forEach((g) => {
      const isSelected = focusGeofence?.id === g.id
      const color = isSelected ? '#7c3aed' : g.activo ? COLORS.active : COLORS.inactive
      const circle = L.circle([g.latitud, g.longitud], {
        radius: g.radio_metros,
        color,
        fillColor: color,
        fillOpacity: isSelected ? 0.25 : 0.15,
        weight: isSelected ? 3 : 2,
      }).addTo(map)

      circle.bindPopup(`<strong>${g.nombre}</strong><br/>Radio: ${g.radio_metros} m<br/>Estado: ${g.activo ? 'Activo' : 'Inactivo'}`)
      circlesRef.current.push(circle)
    })
  }, [geofences, focusGeofence])

  // Centrar mapa cuando cambia la zona seleccionada
  useEffect(() => {
    const map = leafletMap.current
    if (!map || !focusGeofence) return
    map.flyTo([focusGeofence.latitud, focusGeofence.longitud], 15, { duration: 0.8 })
  }, [focusGeofence?.id])

  // Actualizar círculo del nuevo geofence en creación
  useEffect(() => {
    const map = leafletMap.current
    if (!map) return

    // Limpiar marcador y círculo anteriores
    newCircleRef.current?.remove()
    markerRef.current?.remove()

    if (newCenter) {
      newCircleRef.current = L.circle([newCenter.lat, newCenter.lng], {
        radius: newRadius,
        color: COLORS.new,
        fillColor: COLORS.new,
        fillOpacity: 0.2,
        weight: 2,
        dashArray: '6 4',
      }).addTo(map)

      markerRef.current = L.marker([newCenter.lat, newCenter.lng], { icon: PIN_ICON }).addTo(map)
      map.panTo([newCenter.lat, newCenter.lng])
    }
  }, [newCenter, newRadius])

  return (
    <div
      ref={mapRef}
      className="w-full h-80 rounded-xl border border-gray-200 z-0"
      style={{ position: 'relative' }}
    />
  )
}
