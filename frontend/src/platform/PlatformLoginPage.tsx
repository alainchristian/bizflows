import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Button, Callout, TextField } from '@radix-ui/themes'
import { platformLogin, PlatformApiError } from './api.ts'
import { usePlatformAuthStore } from './auth-store.ts'

export function PlatformLoginPage() {
  const accessToken = usePlatformAuthStore((s) => s.accessToken)
  const setAuth = usePlatformAuthStore((s) => s.setAuth)
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (accessToken) {
    return <Navigate to="/platform" replace />
  }

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      const res = await platformLogin({ email: email.trim(), password })
      setAuth({ accessToken: res.accessToken, user: res.user })
      navigate('/platform', { replace: true })
    } catch (err) {
      if (err instanceof PlatformApiError) {
        setError(err.message)
      } else {
        setError('Unable to sign in right now. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-8 shadow-xl">
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
            Admin Console
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
            BizFlow Platform
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Sign in with your platform administrator credentials.
          </p>
        </div>

        {error ? (
          <div className="mb-4">
            <Callout.Root color="red" role="alert">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="platform-email" className="mb-1 block text-sm font-medium text-slate-200">
              Email
            </label>
            <TextField.Root
              id="platform-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@bizflow.example"
            />
          </div>

          <div>
            <label
              htmlFor="platform-password"
              className="mb-1 block text-sm font-medium text-slate-200"
            >
              Password
            </label>
            <TextField.Root
              id="platform-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <Button type="submit" disabled={submitting} className="w-full">
            {submitting ? 'Signing in...' : 'Sign in'}
          </Button>
        </form>
      </div>
    </div>
  )
}
