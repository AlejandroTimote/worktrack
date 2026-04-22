import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useAuthStore } from '../../stores/authStore'
import { parseAuthError } from '../../utils/authErrors'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { PasswordInput } from '../../components/ui/PasswordInput'

const schema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(6, 'Mínimo 6 caracteres'),
})

type FormData = z.infer<typeof schema>

export function LoginPage() {
  const navigate = useNavigate()
  const { signIn } = useAuthStore()
  const [authError, setAuthError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) })

  const onSubmit = async (data: FormData) => {
    setAuthError(null)
    try {
      await signIn(data.email, data.password)
      navigate('/')
    } catch (err: unknown) {
      setAuthError(parseAuthError(err))
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900">WorkTrack</h1>
          <p className="mt-2 text-gray-500">Control de asistencia empresarial</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <h2 className="text-xl font-semibold text-gray-900 mb-6">Iniciar sesión</h2>

          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              label="Email"
              type="email"
              placeholder="tu@empresa.com"
              error={errors.email?.message}
              {...register('email')}
            />
            <PasswordInput
              label="Contraseña"
              placeholder="••••••••"
              error={errors.password?.message}
              {...register('password')}
            />

            {authError && (
              <p className="text-sm text-danger-600 bg-danger-50 rounded-lg px-3 py-2">
                {authError}
              </p>
            )}

            <Button type="submit" loading={isSubmitting} size="lg" className="mt-2">
              Entrar
            </Button>
          </form>

          <div className="mt-4 flex flex-col items-center gap-2 text-sm text-gray-500">
            <Link to="/forgot-password" className="text-primary-600 hover:underline">
              ¿Olvidaste tu contraseña?
            </Link>
            <p>
              ¿No tienes cuenta?{' '}
              <Link to="/register" className="text-primary-600 hover:underline font-medium">
                Registrarse
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
