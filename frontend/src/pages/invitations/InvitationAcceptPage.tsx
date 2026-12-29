import { Button, Callout } from '@radix-ui/themes'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { resendVerificationRequest } from '../../features/auth/api.ts'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { acceptInvitation } from '../../features/team/api.ts'
import { ApiError, EMAIL_NOT_VERIFIED_CODE } from '../../lib/api.ts'
import { useAuthStore } from '../../stores/auth-store.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

export function InvitationAcceptPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isAuthenticated = useAuthStore((state) => state.accessToken !== null)
  const setCurrentOrganizationId = useOrganizationStore(
    (state) => state.setCurrentOrganizationId,
  )

  const mutation = useMutation({
    mutationFn: () => acceptInvitation(id!),
    onSuccess: async (membership) => {
      try {
        await queryClient.fetchQuery({
          queryKey: ['organizations'],
          queryFn: listMyOrganizations,
        })
      } catch {
        await queryClient.invalidateQueries({ queryKey: ['organizations'] })
      }
      setCurrentOrganizationId(membership.organizationId)
      navigate('/account')
    },
  })

  const resendMutation = useMutation({
    mutationFn: resendVerificationRequest,
  })

  const isEmailNotVerifiedError =
    mutation.isError &&
    mutation.error instanceof ApiError &&
    mutation.error.code === EMAIL_NOT_VERIFIED_CODE

  if (!isAuthenticated) {
    return (
      <div>
        <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--bf-brand)]">
          Team invitation
        </p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--bf-text)]">
          You've been invited
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--bf-text-secondary)]">
          Log in or create an account to accept this invitation and join the organization.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link
            className="inline-flex flex-1 items-center justify-center bg-[var(--bf-brand)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--bf-brand-hover)]"
            to="/login"
          >
            Log in
          </Link>
          <Link
            className="inline-flex flex-1 items-center justify-center border border-[var(--bf-border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--bf-text)] transition-colors hover:bg-[var(--bf-bg)]"
            to="/register"
          >
            Sign up
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div>
      <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--bf-brand)]">
        Team invitation
      </p>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--bf-text)]">
        You've been invited
      </h1>
      <p className="mt-2 text-sm text-[var(--bf-text-secondary)]">
        Accept below to join this organization and switch your active workspace.
      </p>

      {isEmailNotVerifiedError ? (
        <Callout.Root color="amber" className="mt-4">
          <Callout.Text>
            Please verify your email address before accepting this invitation. Check your inbox, or
            click below to resend the verification email, then reopen this invitation link after
            verifying.
            {resendMutation.isSuccess ? ' Verification email sent.' : ''}
            {resendMutation.isError
              ? ' Could not resend verification email. Please try again.'
              : ''}
          </Callout.Text>
          <div className="mt-2">
            <Button
              type="button"
              size="1"
              variant="soft"
              disabled={resendMutation.isPending}
              onClick={() => resendMutation.mutate()}
            >
              {resendMutation.isPending ? 'Sending...' : 'Resend verification email'}
            </Button>
          </div>
        </Callout.Root>
      ) : mutation.isError ? (
        <Callout.Root color="red" className="mt-4">
          <Callout.Text>
            {mutation.error instanceof ApiError
              ? mutation.error.message
              : 'Something went wrong. Please try again.'}
          </Callout.Text>
        </Callout.Root>
      ) : null}

      <Button
        size="3"
        className="mt-6 w-full"
        onClick={() => mutation.mutate()}
        disabled={mutation.isPending}
      >
        {mutation.isPending ? 'Accepting...' : 'Accept invitation'}
      </Button>
    </div>
  )
}
