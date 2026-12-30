import { Callout } from '@radix-ui/themes'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { verifyEmailRequest } from '../../features/auth/api.ts'
import { ApiError, RATE_LIMIT_MESSAGE } from '../../lib/api.ts'
import { useAuthStore } from '../../stores/auth-store.ts'

export function VerifyEmailPage() {
  const location = useLocation()
  const queryClient = useQueryClient()
  const isAuthenticated = useAuthStore((s) => s.accessToken !== null)
  const [token] = useState(() => location.hash.replace(/^#/, '').trim())
  const submittedRef = useRef(false)

  const mutation = useMutation({
    mutationFn: verifyEmailRequest,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
    },
  })

  useEffect(() => {
    if (!token || submittedRef.current) return
    submittedRef.current = true
    mutation.mutate({ token })
  }, [token, mutation])

  return (
    <div>
      <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--bf-brand)]">
        Account security
      </p>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--bf-text)]">
        Verify your email
      </h1>

      <div className="mt-6 space-y-4">
        {!token ? (
          <Callout.Root color="red">
            <Callout.Text>
              Verification link is missing a token. Please use the link from your email or request a
              new one.
            </Callout.Text>
          </Callout.Root>
        ) : mutation.isPending || mutation.isIdle ? (
          <p className="text-sm text-[var(--bf-text-secondary)]">Verifying your email address...</p>
        ) : mutation.isError ? (
          <Callout.Root color="red">
            <Callout.Text>
              {mutation.error instanceof ApiError
                ? mutation.error.status === 429
                  ? RATE_LIMIT_MESSAGE
                  : mutation.error.message
                : 'Could not verify your email address. Please request a new link.'}
            </Callout.Text>
          </Callout.Root>
        ) : (
          <Callout.Root color="green">
            <Callout.Text>{mutation.data.message}</Callout.Text>
          </Callout.Root>
        )}

        <Link
          to={isAuthenticated ? '/overview' : '/login'}
          className="inline-flex w-full items-center justify-center rounded-md bg-[var(--bf-brand)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--bf-brand-hover)]"
        >
          {isAuthenticated ? 'Continue to dashboard' : 'Go to log in'}
        </Link>
      </div>
    </div>
  )
}
