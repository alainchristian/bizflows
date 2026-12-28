import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { registerRequest } from '../../features/auth/api.ts'
import { registerSchema, type RegisterValues } from '../../features/auth/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { useAuthStore } from '../../stores/auth-store.ts'

export function RegisterPage() {
  const navigate = useNavigate()
  const setAuth = useAuthStore((state) => state.setAuth)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) })

  const mutation = useMutation({
    mutationFn: registerRequest,
    onSuccess: (data) => {
      setAuth(data)
      navigate('/account')
    },
  })

  return (
    <div>
      <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--color-vermilion)]">
        Get started
      </p>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
        Create your account
      </h1>
      <p className="mt-1 text-sm text-[var(--color-ink-secondary)]">
        Start managing leads, quotations, and invoices in minutes.
      </p>

      <form
        className="mt-6 flex flex-col gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        {mutation.isError && (
          <Callout.Root color="red">
            <Callout.Text>
              {mutation.error instanceof ApiError
                ? mutation.error.message
                : 'Something went wrong. Please try again.'}
            </Callout.Text>
          </Callout.Root>
        )}

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
          Full name
          <TextField.Root type="text" placeholder="Alex Rivera" {...register('fullName')} />
          {errors.fullName && (
            <span className="text-xs font-normal text-red-600">{errors.fullName.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
          Email
          <TextField.Root type="email" placeholder="alex@studio.com" {...register('email')} />
          {errors.email && (
            <span className="text-xs font-normal text-red-600">{errors.email.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
          Password
          <TextField.Root type="password" placeholder="At least 8 characters" {...register('password')} />
          {errors.password && (
            <span className="text-xs font-normal text-red-600">{errors.password.message}</span>
          )}
        </label>

        <Button type="submit" size="3" className="mt-1 w-full" disabled={mutation.isPending}>
          {mutation.isPending ? 'Creating account...' : 'Sign up'}
        </Button>
      </form>

      <p className="mt-6 border-t border-[var(--color-hairline)] pt-5 text-center text-sm text-[var(--color-ink-secondary)]">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-[var(--color-vermilion)] hover:underline">
          Log in
        </Link>
      </p>
    </div>
  )
}
