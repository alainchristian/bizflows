import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Callout } from '@radix-ui/themes'
import { PageHeader } from '../../components/PageHeader.tsx'
import { QueryErrorBanner } from '../../components/QueryErrorBanner.tsx'
import {
  chooseFreePlan,
  getCurrentOrganization,
  getCurrentOrganizationBilling,
} from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { ApiError } from '../../lib/api.ts'
import { formatBillingMoney } from '../../lib/billing-money.ts'
import { formatDateInBusinessTimezone } from '../../lib/intl.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

function formatLimit(limit: number | null): string {
  return limit === null ? 'Unlimited' : String(limit)
}

export function BillingPage() {
  const currentOrganizationId = useOrganizationStore((s) => s.currentOrganizationId)
  const queryClient = useQueryClient()
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [actionError, setActionError] = useState<string | null>(null)

  const organizationQuery = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: Boolean(currentOrganizationId),
    retry: false,
  })
  const billingQuery = useQuery({
    queryKey: ['organizations', 'billing', currentOrganizationId],
    queryFn: getCurrentOrganizationBilling,
    enabled: Boolean(currentOrganizationId),
    retry: false,
  })

  const chooseFreeMutation = useMutation({
    mutationFn: chooseFreePlan,
    onSuccess: (updated) => {
      queryClient.setQueryData(['organizations', 'billing', currentOrganizationId], updated)
      void queryClient.invalidateQueries({ queryKey: ['organizations', 'current'] })
      setActionError(null)
    },
    onError: (err) => {
      setActionError(
        err instanceof ApiError ? err.message : 'Could not switch to the Free plan.',
      )
    },
  })

  const billing = billingQuery.data

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plan & billing"
        description="View your current plan, usage limits, and available plans."
      />

      {billingQuery.isError ? (
        <QueryErrorBanner
          title="Could not load billing information"
          error={billingQuery.error}
          onRetry={() => void billingQuery.refetch()}
        />
      ) : null}

      {actionError ? (
        <Callout.Root color="red" role="alert">
          <Callout.Text>{actionError}</Callout.Text>
        </Callout.Root>
      ) : null}

      {billingQuery.isLoading ? (
        <div className="rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)] p-8 text-center text-sm text-[var(--bf-text-muted)]">
          Loading plan and billing...
        </div>
      ) : null}

      {billing ? (
        <>
          <div className="rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)] p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
                  Current plan
                </div>
                <div className="flex items-center gap-3">
                  <h2 className="text-xl font-semibold text-[var(--bf-text)]">
                    {billing.planName}
                  </h2>
                  <span className="rounded-full bg-[var(--bf-bg-subtle)] px-2.5 py-0.5 text-xs font-medium capitalize text-[var(--bf-text-secondary)]">
                    {billing.state}
                  </span>
                </div>
                {billing.daysLeft !== null &&
                (billing.state === 'trialing' || billing.state === 'active') ? (
                  <p className="text-sm text-[var(--bf-text-secondary)]">
                    {billing.inGracePeriod
                      ? `In grace period: ${billing.daysLeft} day(s) left.`
                      : `${billing.daysLeft} day(s) remaining.`}
                  </p>
                ) : null}
                {billing.state === 'trialing' &&
                billing.upcomingPlanName &&
                billing.upcomingPlanStartsAt ? (
                  <p className="text-sm font-medium text-[var(--bf-text)]">
                    Your {billing.upcomingPlanName} plan starts on{' '}
                    {formatDateInBusinessTimezone(
                      billing.upcomingPlanStartsAt,
                      organizationQuery.data?.timezone,
                    )}
                    .
                  </p>
                ) : null}
                <p className="pt-1 text-sm text-[var(--bf-text-secondary)]">
                  To pay, contact BizFlow.
                </p>
              </div>

              {billing.state === 'expired' && billing.isOwner ? (
                <div className="flex flex-col items-end gap-1">
                  <Button
                    onClick={() => chooseFreeMutation.mutate()}
                    disabled={chooseFreeMutation.isPending || !canWrite}
                    title={writeDisabledReason}
                  >
                    {chooseFreeMutation.isPending ? 'Switching...' : 'Switch to Free'}
                  </Button>
                  {writeDisabledReason && (
                    <p className="text-xs text-[var(--bf-text-muted)]">{writeDisabledReason}</p>
                  )}
                </div>
              ) : null}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-[var(--bf-border)] pt-5 sm:grid-cols-2">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
                  Users (members + pending invitations)
                </div>
                <div className="mt-1 text-lg font-semibold text-[var(--bf-text)]">
                  {billing.state === 'expired' ? (
                    <>
                      {billing.usage.users}{' '}
                      <span className="text-sm font-normal text-[var(--bf-text-muted)]">
                        (no active plan)
                      </span>
                    </>
                  ) : (
                    `${billing.usage.users} / ${formatLimit(billing.limits.maxUsers)}`
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
                  Invoices this month (UTC)
                </div>
                <div className="mt-1 text-lg font-semibold text-[var(--bf-text)]">
                  {billing.state === 'expired' ? (
                    <>
                      {billing.usage.invoicesThisMonth}{' '}
                      <span className="text-sm font-normal text-[var(--bf-text-muted)]">
                        (no active plan)
                      </span>
                    </>
                  ) : (
                    `${billing.usage.invoicesThisMonth} / ${formatLimit(billing.limits.maxInvoicesPerMonth)}`
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {billing.plans.map((plan) => (
              <div
                key={plan.code}
                className="flex flex-col justify-between rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)] p-5"
              >
                <div>
                  <h3 className="text-base font-semibold text-[var(--bf-text)]">{plan.name}</h3>
                  <div className="mt-3 space-y-1 text-sm text-[var(--bf-text-secondary)]">
                    <div>
                      <span className="font-medium text-[var(--bf-text)]">
                        {plan.displayCurrency}:
                      </span>{' '}
                      {formatBillingMoney(plan.displayMonthlyPrice, plan.displayCurrency)}
                    </div>
                  </div>
                  <ul className="mt-4 space-y-1 text-xs text-[var(--bf-text-muted)]">
                    <li>Users: {formatLimit(plan.maxUsers)}</li>
                    <li>Invoices / month: {formatLimit(plan.maxInvoicesPerMonth)}</li>
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  )
}
