import { useEffect, useState, lazy, Suspense } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useGeofenceStore } from '../../stores/geofenceStore'
import { useAuthStore } from '../../stores/authStore'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Badge } from '../../components/ui/Badge'
import type { Database } from '../../types/supabase'
import { PlaceSearch } from '../../components/map/PlaceSearch'

// Carga lazy del mapa para evitar SSR issues con Leaflet
const GeofenceMap = lazy(() =>
  import('../../components/map/GeofenceMap').then((m) => ({ default: m.GeofenceMap }))
)

type ZonaGps = Database['public']['Tables']['zonas_gps']['Row']

const schema = z.object({
  nombre: z.string().min(2, 'Mínimo 2 caracteres').max(60),
  latitud: z.coerce.number().min(-90, 'Latitud inválida').max(90, 'Latitud inválida'),
  longitud: z.coerce.number().min(-180, 'Longitud inválida').max(180, 'Longitud inválida'),
  radio_metros: z.coerce.number().int().min(10, 'Mínimo 10 m').max(50_000, 'Máximo 50 km'),
})
type GeofenceForm = z.infer<typeof schema>

export function GeofencesPage() {
  const { user } = useAuthStore()
  const { geofences, loading, fetchGeofences, createGeofence, deleteGeofence, toggleActive } =
    useGeofenceStore()

  const [modalOpen, setModalOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | null>(null)
  const [mapRadius, setMapRadius] = useState(100)
  const [selectedGeofence, setSelectedGeofence] = useState<ZonaGps | null>(null)

  useEffect(() => { fetchGeofences() }, [])

  // Auto-seleccionar la primera zona cuando se cargan
  useEffect(() => {
    if (geofences.length > 0 && !selectedGeofence) {
      setSelectedGeofence(geofences[0])
    }
  }, [geofences])

  const {
    register, handleSubmit, reset, setValue, watch,
    formState: { errors, isSubmitting },
  } = useForm<GeofenceForm>({
    resolver: zodResolver(schema),
    defaultValues: { radio_metros: 100 },
  })

  const watchedLat = watch('latitud')
  const watchedLng = watch('longitud')
  const watchedRadius = watch('radio_metros')

  // Sincronizar inputs con el marcador del mapa
  useEffect(() => {
    if (watchedLat && watchedLng) {
      setMapCenter({ lat: watchedLat, lng: watchedLng })
    }
  }, [watchedLat, watchedLng])

  useEffect(() => {
    if (watchedRadius > 0) setMapRadius(watchedRadius)
  }, [watchedRadius])

  function handleMapClick(lat: number, lng: number) {
    setValue('latitud', parseFloat(lat.toFixed(6)))
    setValue('longitud', parseFloat(lng.toFixed(6)))
    setMapCenter({ lat, lng })
  }

  const onSubmit = async (data: GeofenceForm) => {
    setFormError(null)
    try {
      await createGeofence({
        empresa_id: user!.profile.empresa_id,
        nombre: data.nombre,
        latitud: data.latitud,
        longitud: data.longitud,
        radio_metros: data.radio_metros,
        activo: true,
      })
      setModalOpen(false)
      reset()
      setMapCenter(null)
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Error al crear la zona GPS')
    }
  }

  const closeModal = () => {
    setModalOpen(false)
    reset()
    setMapCenter(null)
    setFormError(null)
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Zonas de trabajo (GPS)</h1>
          <p className="text-sm text-gray-500">
            Define las áreas desde donde tus empleados pueden fichar. Sin zonas activas, el GPS se registra pero no se valida.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>+ Nueva zona</Button>
      </div>

      {/* Mapa con zonas GPS existentes */}
      <div className="mb-6">
        <Suspense fallback={<div className="h-80 rounded-xl border border-gray-200 bg-gray-50 flex items-center justify-center text-gray-400 text-sm">Cargando mapa...</div>}>
          <GeofenceMap
            geofences={geofences}
            newCenter={null}
            newRadius={100}
            focusGeofence={selectedGeofence}
          />
        </Suspense>
        <p className="text-xs text-gray-400 mt-2">
          Azul = zonas activas · Gris = zonas inactivas
        </p>
      </div>

      {/* Lista de zonas GPS */}
      {loading ? (
        <div className="flex justify-center py-8">
          <span className="h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : geofences.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
          <p className="text-2xl mb-2">📍</p>
          <p className="text-gray-900 font-medium">Sin zonas configuradas</p>
          <p className="text-sm text-gray-400 mt-1">
            Crea una zona para que los fichajes validen la ubicación de tus empleados.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {geofences.map((g) => (
            <GeofenceCard
              key={g.id}
              geofence={g}
              selected={selectedGeofence?.id === g.id}
              onSelect={setSelectedGeofence}
              onToggle={toggleActive}
              onDelete={deleteGeofence}
            />
          ))}
        </div>
      )}

      {/* Modal crear zona GPS */}
      <Modal open={modalOpen} onClose={closeModal} title="Nueva zona de trabajo" size="lg">
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <Input label="Nombre de la zona" placeholder="Oficina central, Almacén Norte..."
            error={errors.nombre?.message} {...register('nombre')} />

          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Latitud"
              type="number"
              step="0.000001"
              placeholder="40.416775"
              error={errors.latitud?.message}
              {...register('latitud')}
            />
            <Input
              label="Longitud"
              type="number"
              step="0.000001"
              placeholder="-3.703790"
              error={errors.longitud?.message}
              {...register('longitud')}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Radio: <span className="text-primary-600 font-bold">{mapRadius} metros</span>
            </label>
            <input
              type="range"
              min={10}
              max={5000}
              step={10}
              value={mapRadius}
              onChange={(e) => {
                const v = Number(e.target.value)
                setMapRadius(v)
                setValue('radio_metros', v)
              }}
              className="w-full accent-primary-600"
            />
            <div className="flex justify-between text-xs text-gray-400 mt-1">
              <span>10 m</span>
              <span>5 km</span>
            </div>
            {errors.radio_metros && (
              <p className="text-xs text-danger-600 mt-1">{errors.radio_metros.message}</p>
            )}
          </div>

          {/* Buscador de lugares */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Buscar lugar
            </label>
            <PlaceSearch
              onSelect={(lat, lng, name) => {
                setValue('latitud', parseFloat(lat.toFixed(6)))
                setValue('longitud', parseFloat(lng.toFixed(6)))
                setValue('nombre', (watch('nombre') || name.split(',')[0]))
                setMapCenter({ lat, lng })
              }}
            />
          </div>

          {/* Mapa interactivo para posicionar */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">
              O haz click directamente en el mapa
            </p>
            <Suspense fallback={<div className="h-64 bg-gray-50 rounded-xl border flex items-center justify-center text-sm text-gray-400">Cargando mapa...</div>}>
              <GeofenceMap
                geofences={geofences}
                newCenter={mapCenter}
                newRadius={mapRadius}
                onMapClick={handleMapClick}
              />
            </Suspense>
            <p className="text-xs text-gray-400 mt-1">
              Naranja punteado = nueva zona que estás creando
            </p>
          </div>

          {formError && (
            <p className="text-sm text-danger-600 bg-danger-50 rounded-lg px-3 py-2">{formError}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={closeModal}>Cancelar</Button>
            <Button type="submit" loading={isSubmitting} disabled={!mapCenter}>
              Crear zona
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

function GeofenceCard({
  geofence,
  selected,
  onSelect,
  onToggle,
  onDelete,
}: {
  geofence: ZonaGps
  selected: boolean
  onSelect: (g: ZonaGps) => void
  onToggle: (id: string, active: boolean) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [toggling, setToggling] = useState(false)
  const [deleting, setDeleting] = useState(false)

  return (
    <div
      onClick={() => onSelect(geofence)}
      className={`bg-white rounded-xl border px-5 py-4 flex items-center justify-between cursor-pointer transition-all ${
        selected
          ? 'border-violet-400 ring-2 ring-violet-100 shadow-sm'
          : 'border-gray-200 hover:border-gray-300'
      }`}
    >
      <div className="flex items-center gap-4">
        <div
          className="w-3 h-3 rounded-full shrink-0"
          style={{ backgroundColor: selected ? '#7c3aed' : geofence.activo ? '#2563eb' : '#9ca3af' }}
        />
        <div>
          <p className="font-medium text-gray-900">{geofence.nombre}</p>
          <p className="text-xs text-gray-400">
            {geofence.latitud.toFixed(5)}, {geofence.longitud.toFixed(5)} · Radio: {geofence.radio_metros} m
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
        <Badge variant={geofence.activo ? 'success' : 'neutral'}>
          {geofence.activo ? 'Activa' : 'Inactiva'}
        </Badge>
        <button
          onClick={async () => {
            setToggling(true)
            await onToggle(geofence.id, !geofence.activo).catch(() => {})
            setToggling(false)
          }}
          disabled={toggling}
          className="text-xs text-primary-600 hover:underline disabled:opacity-50"
        >
          {toggling ? '...' : geofence.activo ? 'Desactivar' : 'Activar'}
        </button>
        <button
          onClick={async () => {
            if (!confirm(`¿Eliminar la zona "${geofence.nombre}"? Esta acción no se puede deshacer.`)) return
            setDeleting(true)
            await onDelete(geofence.id).catch(() => {})
            setDeleting(false)
          }}
          disabled={deleting}
          className="text-xs text-danger-600 hover:underline disabled:opacity-50"
        >
          {deleting ? '...' : 'Eliminar'}
        </button>
      </div>
    </div>
  )
}
