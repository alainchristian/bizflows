import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { forgotPasswordRequest } from '../../features/auth/api.ts'
import { ApiError, RATE_LIMIT_MESSAGE } from '../../lib/api.ts'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: forgotPasswordRequest,
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = email.trim()
    if (!trimmed || !trimmed.includes('@')) {
      setValidationError('Enter a valid email address')
      return
    }
    setValidationError(null)
    mutation.mutate({ email: trimmed })
  }

  return (
    <div>
      <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--bf-brand)]">
        Account recovery
      </p>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--bf-text)]">
        Forgot password
      </h1>
      <p className="mt-1 text-sm text-[var(--bf-text-secondary)]">
        Enter your email address and we will send you a password reset link.
      </p>

      {mutation.isSuccess ? (
        <Callout.Root color="green" className="mt-6">
          <Callout.Text>{mutation.data.message}</Callout.Text>
        </Callout.Root>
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

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Email
            <TextField.Root
              type="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {validationError && (
              <span className="text-xs font-normal text-red-600">{validationError}</span>
            )}
          </label>

          <Button type="submit" size="3" className="mt-1 w-full" disabled={mutation.isPending}>
            {mutation.isPending ? 'Sending...' : 'Send reset link'}
          </Button>
        </form>
      )}

      <p className="mt-6 border-t border-[var(--bf-border)] pt-5 text-center text-sm text-[var(--bf-text-secondary)]">
        Remembered your password?{' '}
        <Link to="/login" className="font-medium text-[var(--bf-brand)] hover:underline">
          Back to log in
        </Link>
      </p>
    </div>
  )
}
