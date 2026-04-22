import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '../../lib/supabase'
import { parseAuthError } from '../../utils/authErrors'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'

const schema = z.object({
  companyName: z.string().min(2, 'Mínimo 2 caracteres'),
  fullName: z.string().min(2, 'Mínimo 2 caracteres'),
  email: z.string().email('Email inválido'),
  password: z.string().min(8, 'Mínimo 8 caracteres'),
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: 'Las contraseñas no coinciden',
  path: ['confirmPassword'],
})

type FormData = z.infer<typeof schema>

export function RegisterPage() {
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) })

  const onSubmit = async (data: FormData) => {
    setError(null)
    try {
      // El registro se hace via Edge Function para garantizar atomicidad y seguridad.
      // La Edge Function usa service_role: el cliente nunca puede manipular
      // company_id ni el rol del nuevo usuario.
      const res = await supabase.functions.invoke('register-company', {
        body: {
          companyName: data.companyName,
          fullName: data.fullName,
          email: data.email,
          password: data.password,
        },
      })

      if (res.error) throw res.error
      if (res.data?.error) throw new Error(res.data.error)

      setSuccess(true)
    } catch (err: unknown) {
      setError(parseAuthError(err))
    }
  }

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-md text-center">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
            <div className="text-5xl mb-4">✉️</div>
            <h2 className="text-xl font-semibold text-gray-900 mb-2">
              Revisa tu email
            </h2>
            <p className="text-gray-500 mb-6">
              Te hemos enviado un enlace de confirmación. Confirma tu email
              para empezar a usar WorkTrack.
            </p>
            <Link to="/login">
              <Button variant="secondary" className="w-full">
                Ir al login
              </Button>
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900">WorkTrack</h1>
          <p className="mt-2 text-gray-500">Crea tu empresa en minutos</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <h2 className="text-xl font-semibold text-gray-900 mb-6">
            Registro de empresa
          </h2>

          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <Input
              label="Nombre de la empresa"
              placeholder="Acme S.A."
              error={errors.companyName?.message}
              {...register('companyName')}
            />
            <Input
              label="Tu nombre completo"
              placeholder="Juan García"
              error={errors.fullName?.message}
              {...register('fullName')}
            />
            <Input
              label="Email"
              type="email"
              placeholder="admin@empresa.com"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input
              label="Contraseña"
              type="password"
              placeholder="Mínimo 8 caracteres"
              error={errors.password?.message}
              {...register('password')}
            />
            <Input
              label="Confirmar contraseña"
              type="password"
              placeholder="Repite la contraseña"
              error={errors.confirmPassword?.message}
              {...register('confirmPassword')}
            />

            {error && (
              <p className="text-sm text-danger-600 bg-danger-50 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <Button type="submit" loading={isSubmitting} size="lg" className="mt-2">
              Crear empresa
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-gray-500">
            ¿Ya tienes cuenta?{' '}
            <Link to="/login" className="text-primary-600 hover:underline font-medium">
              Iniciar sesión
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
