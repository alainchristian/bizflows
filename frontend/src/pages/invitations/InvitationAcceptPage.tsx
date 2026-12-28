import { Button, Callout } from '@radix-ui/themes'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { acceptInvitation } from '../../features/team/api.ts'
import { ApiError } from '../../lib/api.ts'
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
      setCurrentOrganizationId(membership.organizationId)
      await queryClient.invalidateQueries({ queryKey: ['organizations'] })
      navigate('/account')
    },
  })

  if (!isAuthenticated) {
    return (
      <div>
        <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--color-vermilion)]">
          Team invitation
        </p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
          You've been invited
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
          Log in or create an account to accept this invitation and join the organization.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link
            className="inline-flex flex-1 items-center justify-center bg-[var(--color-vermilion)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--color-vermilion-hover)]"
            to="/login"
          >
            Log in
          </Link>
          <Link
            className="inline-flex flex-1 items-center justify-center border border-[var(--color-hairline-strong)] px-4 py-2.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-paper)]"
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
      <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--color-vermilion)]">
        Team invitation
      </p>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
        You've been invited
      </h1>
      <p className="mt-2 text-sm text-[var(--color-ink-secondary)]">
        Accept below to join this organization and switch your active workspace.
      </p>

      {mutation.isError && (
        <Callout.Root color="red" className="mt-4">
          <Callout.Text>
            {mutation.error instanceof ApiError
              ? mutation.error.message
              : 'Something went wrong. Please try again.'}
          </Callout.Text>
        </Callout.Root>
      )}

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
