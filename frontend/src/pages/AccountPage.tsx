import { Button } from '@radix-ui/themes'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader.tsx'
import { meRequest } from '../features/auth/api.ts'
import { getCurrentOrganization } from '../features/organizations/api.ts'
import { useAuthStore } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

export function AccountPage() {
  const navigate = useNavigate()
  const clearAuth = useAuthStore((state) => state.clearAuth)
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const clearCurrentOrganizationId = useOrganizationStore(
    (state) => state.clearCurrentOrganizationId,
  )

  const { data: user, isLoading, isError } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: meRequest,
  })

  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })

  function handleLogout() {
    clearAuth()
    clearCurrentOrganizationId()
    navigate('/login')
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Your account"
        description="Manage your profile details and active organization."
        actions={
          <Button variant="soft" color="gray" onClick={handleLogout}>
            Log out
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6">
          <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--color-ink-muted)]">
            Profile
          </p>
          {isLoading && <p className="mt-3 text-sm text-[var(--color-ink-muted)]">Loading...</p>}
          {isError && (
            <p className="mt-3 text-sm text-red-600">Could not load your account details.</p>
          )}
          {user && (
            <div className="mt-3 space-y-1">
              <p className="text-lg font-semibold text-[var(--color-ink)]">{user.fullName}</p>
              <p className="text-sm text-[var(--color-ink-secondary)]">{user.email}</p>
            </div>
          )}
        </section>

        <section className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-numeric text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-ink-muted)]">
              Organization
            </h2>
            <Link
              to="/organizations/new"
              className="text-xs font-medium text-[var(--color-vermilion)] hover:underline"
            >
              + New organization
            </Link>
          </div>

          {currentOrganizationId === null ? (
            <p className="mt-3 text-sm text-[var(--color-ink-secondary)]">
              You don't belong to an organization yet.{' '}
              <Link className="font-medium text-[var(--color-vermilion)] hover:underline" to="/organizations/new">
                Create one
              </Link>
            </p>
          ) : (
            organization && (
              <div className="mt-3 space-y-1">
                <p className="text-lg font-semibold text-[var(--color-ink)]">
                  {organization.name}
                </p>
                <p className="font-numeric text-xs text-[var(--color-ink-secondary)]">
                  {organization.countryCode} · {organization.baseCurrency}
                </p>
              </div>
            )
          )}
        </section>
      </div>
    </div>
  )
}
