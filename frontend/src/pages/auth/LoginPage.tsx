import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { loginRequest } from '../../features/auth/api.ts'
import { loginSchema, type LoginValues } from '../../features/auth/schemas.ts'
import { ApiError, RATE_LIMIT_MESSAGE } from '../../lib/api.ts'
import { useAuthStore } from '../../stores/auth-store.ts'

export function LoginPage() {
  const navigate = useNavigate()
  const setAuth = useAuthStore((state) => state.setAuth)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })

  const mutation = useMutation({
    mutationFn: loginRequest,
    onSuccess: (data) => {
      setAuth(data)
      navigate('/account')
    },
  })

  return (
    <div>
      <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--bf-brand)]">
        Sign in
      </p>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--bf-text)]">
        Log in
      </h1>
      <p className="mt-1 text-sm text-[var(--bf-text-secondary)]">
        Enter your credentials to open your workspace.
      </p>

      <form
        className="mt-6 flex flex-col gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        {mutation.isError && (
          <Callout.Root color="red">
            <Callout.Text>
              {mutation.error instanceof ApiError
                ? mutation.error.status === 429
                  ? RATE_LIMIT_MESSAGE
                  : mutation.error.message
                : 'Something went wrong. Please try again.'}
            </Callout.Text>
          </Callout.Root>
        )}

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Email
          <TextField.Root type="email" placeholder="you@company.com" {...register('email')} />
          {errors.email && (
            <span className="text-xs font-normal text-red-600">{errors.email.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          <span className="flex items-center justify-between">
            <span>Password</span>
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
            >
              Forgot password?
            </Link>
          </span>
          <TextField.Root type="password" placeholder="••••••••" {...register('password')} />
          {errors.password && (
            <span className="text-xs font-normal text-red-600">{errors.password.message}</span>
          )}
        </label>

        <Button type="submit" size="3" className="mt-1 w-full" disabled={mutation.isPending}>
          {mutation.isPending ? 'Logging in...' : 'Log in'}
        </Button>
      </form>

      <p className="mt-6 border-t border-[var(--bf-border)] pt-5 text-center text-sm text-[var(--bf-text-secondary)]">
        Don't have an account?{' '}
        <Link to="/register" className="font-medium text-[var(--bf-brand)] hover:underline">
          Sign up
        </Link>
      </p>
    </div>
  )
}
