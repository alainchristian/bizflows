import { Button, Callout, Checkbox, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader.tsx'
import { meRequest } from '../features/auth/api.ts'
import {
  getCurrentOrganization,
  updateOrganizationSettings,
} from '../features/organizations/api.ts'
import { useCurrentOrganizationRole } from '../features/organizations/use-current-org-role.ts'
import {
  useCanCreateOrganization,
  useOrganizationWriteAccess,
} from '../features/organizations/use-organization-write-access.ts'
import { ApiError } from '../lib/api.ts'
import { TIMEZONE_OPTIONS } from '../lib/intl.ts'
import { useAuthStore } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

const DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']

export function AccountPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const clearAuth = useAuthStore((state) => state.clearAuth)
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const clearCurrentOrganizationId = useOrganizationStore(
    (state) => state.clearCurrentOrganizationId,
  )
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const { canCreate: canCreateOrg, disabledReason: createOrgDisabledReason } =
    useCanCreateOrganization()

  const { data: user, isLoading, isError } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: meRequest,
  })

  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const { role: currentRole } = useCurrentOrganizationRole()
  const isOwner = currentRole === 'owner'

  const [invoicePrefix, setInvoicePrefix] = useState('')
  const [dateFormat, setDateFormat] = useState('DD/MM/YYYY')
  const [taxInclusive, setTaxInclusive] = useState(false)
  const [timezone, setTimezone] = useState('UTC')

  useEffect(() => {
    if (!organization?.settings) return
    setInvoicePrefix(organization.settings.invoiceNumberPrefix)
    setDateFormat(organization.settings.dateFormat)
    setTaxInclusive(organization.settings.taxInclusivePricing)
    setTimezone(organization.timezone || 'UTC')
  }, [organization])

  const settingsMutation = useMutation({
    mutationFn: () =>
      updateOrganizationSettings({
        invoiceNumberPrefix: invoicePrefix,
        dateFormat,
        taxInclusivePricing: taxInclusive,
        ...(isOwner ? { timezone } : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['organizations', 'current', currentOrganizationId],
      })
    },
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
        description="Manage your profile details, active organization, and billing preferences."
        actions={
          <Button variant="soft" color="gray" onClick={handleLogout}>
            Log out
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="bf-card p-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
            Profile
          </p>
          {isLoading && <p className="mt-3 text-sm text-[var(--bf-text-muted)]">Loading...</p>}
          {isError && (
            <p className="mt-3 text-sm text-[var(--bf-danger)]">
              Could not load your account details.
            </p>
          )}
          {user && (
            <div className="mt-3 space-y-1">
              <p className="text-lg font-semibold text-[var(--bf-text)]">{user.fullName}</p>
              <p className="text-sm text-[var(--bf-text-secondary)]">{user.email}</p>
            </div>
          )}
        </section>

        <section className="bf-card p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
              Organization
            </h2>
            {canCreateOrg ? (
              <Link
                to="/organizations/new"
                className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
              >
                + New organization
              </Link>
            ) : (
              <button
                type="button"
                disabled
                title={createOrgDisabledReason}
                className="cursor-not-allowed text-xs font-medium text-[var(--bf-text-muted)] opacity-60"
              >
                + New organization
              </button>
            )}
          </div>

          {currentOrganizationId === null ? (
            <p className="mt-3 text-sm text-[var(--bf-text-secondary)]">
              You don't belong to an organization yet.{' '}
              <Link
                className="font-medium text-[var(--bf-brand)] hover:underline"
                to="/organizations/new"
              >
                Create one
              </Link>
            </p>
          ) : (
            organization && (
              <div className="mt-3 space-y-1">
                <p className="text-lg font-semibold text-[var(--bf-text)]">{organization.name}</p>
                <p className="font-numeric text-xs text-[var(--bf-text-secondary)]">
                  {organization.countryCode} · {organization.baseCurrency} · {organization.timezone || 'UTC'} · Next invoice #
                  {organization.settings?.invoiceNumberNext ?? 1}
                </p>
              </div>
            )
          )}
        </section>
      </div>

      {/* Organization Settings Form */}
      {organization?.settings && (
        <section className="bf-card max-w-2xl p-6">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Organization settings</h2>
          <p className="mt-1 text-xs text-[var(--bf-text-muted)]">
            Configure invoice numbering prefix, date formatting, and default tax display.
          </p>

          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              settingsMutation.mutate()
            }}
          >
            {settingsMutation.isError && (
              <Callout.Root color="red">
                <Callout.Text>
                  {settingsMutation.error instanceof ApiError
                    ? settingsMutation.error.message
                    : 'Could not update organization settings.'}
                </Callout.Text>
              </Callout.Root>
            )}
            {settingsMutation.isSuccess && (
              <Callout.Root color="green">
                <Callout.Text>Organization settings saved.</Callout.Text>
              </Callout.Root>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                Invoice number prefix
                <TextField.Root
                  placeholder="e.g. INV-"
                  value={invoicePrefix}
                  disabled={!canWrite}
                  onChange={(e) => setInvoicePrefix(e.target.value)}
                />
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                Date format
                <select
                  aria-label="Date format"
                  value={dateFormat}
                  disabled={!canWrite}
                  title={writeDisabledReason}
                  onChange={(e) => setDateFormat(e.target.value)}
                  className="h-9 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)] disabled:opacity-60"
                >
                  {DATE_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
              Business time zone
              <select
                aria-label="Business time zone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={!isOwner || !canWrite}
                title={writeDisabledReason}
                className="h-9 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)] disabled:opacity-60"
              >
                {timezone && !TIMEZONE_OPTIONS.includes(timezone) ? (
                  <option value={timezone}>{timezone}</option>
                ) : null}
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              {!isOwner && (
                <span className="text-[11px] font-normal text-[var(--bf-text-muted)]">
                  Only the organization owner can change the business time zone.
                </span>
              )}
            </label>

            <label className="flex items-center gap-2.5 text-sm text-[var(--bf-text-secondary)]">
              <Checkbox
                checked={taxInclusive}
                disabled={!canWrite}
                onCheckedChange={(checked) => setTaxInclusive(checked === true)}
              />
              Default to tax-inclusive pricing
            </label>

            <div className="space-y-1.5">
              <Button
                type="submit"
                disabled={settingsMutation.isPending || !canWrite}
                title={writeDisabledReason}
              >
                {settingsMutation.isPending ? 'Saving...' : 'Save settings'}
              </Button>
              {writeDisabledReason && (
                <p className="text-xs text-[var(--bf-text-muted)]">{writeDisabledReason}</p>
              )}
            </div>
          </form>
        </section>
      )}
    </div>
  )
}
