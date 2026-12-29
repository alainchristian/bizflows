import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { resetPasswordRequest } from '../../features/auth/api.ts'
import { ApiError, RATE_LIMIT_MESSAGE } from '../../lib/api.ts'

export function ResetPasswordPage() {
  const location = useLocation()
  const [token] = useState(() => location.hash.replace(/^#/, '').trim())
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: resetPasswordRequest,
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!token) {
      setValidationError('Reset link is missing a token. Request a new password reset link.')
      return
    }
    if (password.length < 8) {
      setValidationError('Password must be at least 8 characters')
      return
    }
    if (password !== confirmPassword) {
      setValidationError('Passwords do not match')
      return
    }
    setValidationError(null)
    mutation.mutate({ token, password })
  }

  return (
    <div>
      <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--bf-brand)]">
        Account recovery
      </p>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--bf-text)]">
        Set a new password
      </h1>
      <p className="mt-1 text-sm text-[var(--bf-text-secondary)]">
        Choose a new password with at least 8 characters.
      </p>

      {mutation.isSuccess ? (
        <div className="mt-6 space-y-4">
          <Callout.Root color="green">
            <Callout.Text>{mutation.data.message}</Callout.Text>
          </Callout.Root>
          <Link
            to="/login"
            className="inline-flex w-full items-center justify-center rounded-md bg-[var(--bf-brand)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--bf-brand-hover)]"
          >
            Go to log in
          </Link>
        </div>
      ) : !token ? (
        <div className="mt-6 space-y-4">
          <Callout.Root color="red">
            <Callout.Text>
              Invalid or missing password reset link. Please request a new one.
            </Callout.Text>
          </Callout.Root>
          <Link
            to="/forgot-password"
            className="inline-flex text-sm font-medium text-[var(--bf-brand)] hover:underline"
          >
            Request a new reset link
          </Link>
        </div>
      ) : (
        <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit}>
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

          {validationError && (
            <Callout.Root color="red">
              <Callout.Text>{validationError}</Callout.Text>
            </Callout.Root>
          )}

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            New password
            <TextField.Root
              type="password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Confirm new password
            <TextField.Root
              type="password"
              placeholder="Repeat your new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </label>

          <Button type="submit" size="3" className="mt-1 w-full" disabled={mutation.isPending}>
            {mutation.isPending ? 'Resetting...' : 'Reset password'}
          </Button>
        </form>
      )}

      <p className="mt-6 border-t border-[var(--bf-border)] pt-5 text-center text-sm text-[var(--bf-text-secondary)]">
        <Link to="/login" className="font-medium text-[var(--bf-brand)] hover:underline">
          Back to log in
        </Link>
      </p>
    </div>
  )
}
