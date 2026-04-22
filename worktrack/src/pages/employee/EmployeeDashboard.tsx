import { useAuthStore } from '../../stores/authStore'

export function EmployeeDashboard() {
  const { user, signOut } = useAuthStore()

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex justify-between items-center">
        <div>
          <h1 className="text-lg font-semibold text-gray-900">WorkTrack</h1>
          <p className="text-xs text-gray-500">Mi espacio</p>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-700">{user?.profile.nombre_completo}</span>
          <button
            onClick={signOut}
            className="text-sm text-gray-500 hover:text-gray-900"
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      <main className="p-6 flex flex-col items-center gap-6">
        <div className="w-full max-w-sm bg-white rounded-2xl border border-gray-200 p-8 text-center">
          <p className="text-gray-500 mb-6">Estado actual</p>
          <div className="text-5xl font-bold text-gray-300 mb-6">—</div>
          <p className="text-sm text-gray-400">
            El módulo de fichaje se implementa en el paso 2 del roadmap.
          </p>
        </div>
      </main>
    </div>
  )
}
