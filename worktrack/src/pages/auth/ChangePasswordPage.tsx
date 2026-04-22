/**
 * ChangePasswordPage.tsx
 * ----------------------
 * Página de cambio obligatorio de contraseña.
 * Se muestra cuando el super admin resetea la clave de un usuario
 * (debe_cambiar_clave=true en perfiles). El usuario no puede navegar
 * a ninguna otra sección hasta completar el cambio.
 *
 * Flujo:
 *   1. Usuario inicia sesión con la clave temporal asignada por el admin.
 *   2. ProtectedRoute detecta debe_cambiar_clave=true → redirige aquí.
 *   3. Usuario introduce nueva clave (mínimo 8 caracteres, confirmación).
 *   4. supabase.auth.updateUser({ password }) → actualiza en Auth.
 *   5. perfiles.debe_cambiar_clave = false → se limpia el flag.
 *   6. Redirige a la pantalla principal según el rol.
 */

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../stores/authStore'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

const schema = z.object({
  nuevaClave:   z.string().min(8, 'Mínimo 8 caracteres').max(72),
  confirmarClave: z.string().min(8, 'Mínimo 8 caracteres'),
}).refine((d) => d.nuevaClave === d.confirmarClave, {
  message: 'Las contraseñas no coinciden',
  path: ['confirmarClave'],
})
type Form = z.infer<typeof schema>

export function ChangePasswordPage() {
  const { loadProfile } = useAuthStore()
  const [serverError, setServerError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const { register, handleSubmit, formState: { errors, isSubmitting } } =
    useForm<Form>({ resolver: zodResolver(schema) })

  async function onSubmit(data: Form) {
    setServerError(null)

    // 1. Cambiar contraseña en Supabase Auth
    const { error: authErr } = await supabase.auth.updateUser({ password: data.nuevaClave })
    if (authErr) {
      setServerError('Error al cambiar la contraseña: ' + authErr.message)
      return
    }

    // 2. Limpiar el flag via RPC (SECURITY DEFINER bypasa RLS)
    const { error: rpcErr } = await supabase.rpc('clear_debe_cambiar_clave')
    if (rpcErr) {
      setServerError('Contraseña cambiada pero ocurrió un error interno: ' + rpcErr.message)
      return
    }

    // 3. Recargar el perfil — cuando debe_cambiar_clave=false,
    //    ProtectedRoute redirige automáticamente a la pantalla principal.
    setDone(true)
    await loadProfile()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary-50 to-indigo-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-8">

        {/* Icono + título */}
        <div className="flex flex-col items-center gap-3 mb-8">
          <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center text-3xl">
            🔐
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Cambio de contraseña</h1>
          <p className="text-sm text-gray-500 text-center">
            Tu administrador ha restablecido tu contraseña. Debes establecer una nueva
            antes de continuar usando la aplicación.
          </p>
        </div>

        {done ? (
          <div className="flex flex-col items-center gap-3 py-4">
            <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center text-3xl">✅</div>
            <p className="text-green-700 font-semibold text-center">
              Contraseña cambiada correctamente. Redirigiendo...
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              label="Nueva contraseña"
              type="password"
              placeholder="Mínimo 8 caracteres"
              error={errors.nuevaClave?.message}
              {...register('nuevaClave')}
            />
            <Input
              label="Confirmar nueva contraseña"
              type="password"
              placeholder="Repite la contraseña"
              error={errors.confirmarClave?.message}
              {...register('confirmarClave')}
            />

            {serverError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                {serverError}
              </div>
            )}

            <div className="mt-2">
              <Button type="submit" loading={isSubmitting} className="w-full">
                Establecer nueva contraseña
              </Button>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700">
              <strong>Requisitos:</strong> mínimo 8 caracteres. Elige una contraseña que no hayas
              usado antes y que sea fácil de recordar solo para ti.
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
