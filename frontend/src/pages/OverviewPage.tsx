import { Button } from '@radix-ui/themes'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { MetricStrip } from '../components/MetricStrip.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import { StatusBadge, type StatusTone } from '../components/StatusBadge.tsx'
import { fromPriceAmount } from '../features/catalog/schemas.ts'
import { listCustomers, listLeads } from '../features/crm/api.ts'
import { listInvoices, type InvoiceStatus } from '../features/invoicing/api.ts'
import { getCurrentOrganization } from '../features/organizations/api.ts'
import { listPayments } from '../features/payments/api.ts'
import { listQuotations, type QuotationStatus } from '../features/quotations/api.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

const INVOICE_TONE: Record<InvoiceStatus, StatusTone> = {
  draft: 'neutral',
  sent: 'brand',
  partially_paid: 'warning',
  paid: 'success',
  overdue: 'danger',
  void: 'neutral',
}

const QUOTATION_TONE: Record<QuotationStatus, StatusTone> = {
  draft: 'neutral',
  sent: 'brand',
  accepted: 'success',
  rejected: 'danger',
  expired: 'warning',
}

export function OverviewPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)

  const organizationQuery = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const invoicesQuery = useQuery({
    queryKey: ['invoices', currentOrganizationId],
    queryFn: listInvoices,
    enabled: currentOrganizationId !== null,
  })
  const quotationsQuery = useQuery({
    queryKey: ['quotations', currentOrganizationId],
    queryFn: listQuotations,
    enabled: currentOrganizationId !== null,
  })
  const leadsQuery = useQuery({
    queryKey: ['crm', 'leads', currentOrganizationId],
    queryFn: listLeads,
    enabled: currentOrganizationId !== null,
  })
  const customersQuery = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })
  const paymentsQuery = useQuery({
    queryKey: ['payments', currentOrganizationId],
    queryFn: listPayments,
    enabled: currentOrganizationId !== null,
  })

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.{' '}
        <Link to="/organizations/new" className="font-medium text-[var(--bf-brand)] hover:underline">
          Create organization
        </Link>
      </div>
    )
  }

  const queries = [
    organizationQuery,
    invoicesQuery,
    quotationsQuery,
    leadsQuery,
    customersQuery,
    paymentsQuery,
  ]
  const failedQuery = queries.find((q) => q.isError)
  const isInitialLoading = queries.some((q) => q.isLoading)

  const retryFailed = () => {
    for (const q of queries) {
      if (q.isError) {
        void q.refetch()
      }
    }
  }

  if (isInitialLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Dashboard"
          title="Operational Dashboard"
          description="Real-time financial position across billing, quotations, and active pipeline."
        />
        <p className="text-sm text-[var(--bf-text-muted)]">Loading dashboard...</p>
      </div>
    )
  }

  if (failedQuery) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Dashboard"
          title="Operational Dashboard"
          description="Real-time financial position across billing, quotations, and active pipeline."
        />
        <QueryErrorBanner
          title="Could not load dashboard data"
          error={failedQuery.error}
          onRetry={retryFailed}
        />
      </div>
    )
  }

  const organization = organizationQuery.data
  const allInvoices = invoicesQuery.data ?? []
  const allQuotations = quotationsQuery.data ?? []
  const allLeads = leadsQuery.data ?? []
  const allCustomers = customersQuery.data ?? []
  const allPayments = paymentsQuery.data ?? []
  const currency = organization?.baseCurrency ?? allInvoices[0]?.currencyCode ?? 'USD'
  const customerNameById = new Map(allCustomers.map((c) => [c.id, c.name]))

  const issuedInvoices = allInvoices.filter((i) => i.status !== 'draft' && i.status !== 'void')
  const nonVoidInvoices = allInvoices.filter((i) => i.status !== 'void')
  const completedPayments = allPayments.filter((p) => p.status === 'completed')

  const collectedCents = completedPayments.reduce((sum, p) => sum + p.amount, 0)
  const totalBilledCents = issuedInvoices.reduce((sum, i) => sum + i.totalAmount, 0)
  const nonVoidTotalCents = nonVoidInvoices.reduce((sum, i) => sum + i.totalAmount, 0)
  const outstandingCents = issuedInvoices.reduce((sum, inv) => sum + inv.balanceDue, 0)
  const overdueInvoices = issuedInvoices.filter((i) => i.status === 'overdue')
  const openQuotesCents = allQuotations
    .filter((q) => q.status === 'draft' || q.status === 'sent')
    .reduce((sum, q) => sum + q.totalAmount, 0)
  const activeLeads = allLeads.filter((l) => l.status !== 'converted' && l.status !== 'lost')

  // Real billing status breakdown computed from live invoices
  const statusBuckets: { label: string; count: number; amount: number; barColor: string }[] = [
    {
      label: 'Paid',
      count: allInvoices.filter((i) => i.status === 'paid').length,
      amount: allInvoices.filter((i) => i.status === 'paid').reduce((s, i) => s + i.totalAmount, 0),
      barColor: 'bg-[var(--bf-success)]',
    },
    {
      label: 'Sent / Open',
      count: allInvoices.filter((i) => i.status === 'sent' || i.status === 'partially_paid').length,
      amount: allInvoices
        .filter((i) => i.status === 'sent' || i.status === 'partially_paid')
        .reduce((s, i) => s + i.totalAmount, 0),
      barColor: 'bg-[var(--bf-brand)]',
    },
    {
      label: 'Overdue',
      count: overdueInvoices.length,
      amount: overdueInvoices.reduce((s, i) => s + i.totalAmount, 0),
      barColor: 'bg-[var(--bf-danger)]',
    },
    {
      label: 'Draft',
      count: allInvoices.filter((i) => i.status === 'draft').length,
      amount: allInvoices.filter((i) => i.status === 'draft').reduce((s, i) => s + i.totalAmount, 0),
      barColor: 'bg-[var(--bf-border-strong)]',
    },
  ]

  const acceptedQuotes = allQuotations.filter((q) => q.status === 'accepted')
  const draftInvoices = allInvoices.filter((i) => i.status === 'draft')

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={organization ? `${organization.name} · ${organization.baseCurrency}` : 'Dashboard'}
        title="Operational Dashboard"
        description="Real-time financial position across billing, quotations, and active pipeline."
        actions={
          <>
            <Button variant="outline" color="gray" onClick={() => navigate('/quotations/new')}>
              New quotation
            </Button>
            <Button onClick={() => navigate('/invoices/new')}>New invoice</Button>
          </>
        }
      />

      <MetricStrip
        items={[
          {
            label: 'Total Billed',
            value: fromPriceAmount(totalBilledCents),
            unit: currency,
            detail: `${issuedInvoices.length} issued invoices`,
          },
          {
            label: 'Payments Collected',
            value: fromPriceAmount(collectedCents),
            unit: currency,
            detail: `${allPayments.filter((p) => p.status === 'completed').length} completed payments`,
            accent: 'success',
          },
          {
            label: 'Outstanding Balance',
            value: fromPriceAmount(outstandingCents),
            unit: currency,
            detail: `${overdueInvoices.length} overdue`,
            accent: overdueInvoices.length > 0 ? 'danger' : 'brand',
          },
          {
            label: 'Open Quotations',
            value: fromPriceAmount(openQuotesCents),
            unit: currency,
            detail: `${acceptedQuotes.length} accepted · ${activeLeads.length} leads`,
          },
        ]}
      />

      {/* Billing Distribution + Pending Actions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="bf-card p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--bf-text)]">
                Invoice Status Distribution
              </h2>
              <p className="text-xs text-[var(--bf-text-muted)]">
                Share of non-void invoice totals ({currency}); drafts excluded from Total Billed
              </p>
            </div>
            <Link
              to="/invoices"
              className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
            >
              Manage invoices →
            </Link>
          </div>

          <div className="mt-5 space-y-3.5">
            {statusBuckets.map((bucket) => {
              const pct =
                nonVoidTotalCents > 0 ? Math.round((bucket.amount / nonVoidTotalCents) * 100) : 0
              return (
                <div key={bucket.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--bf-text)]">
                      {bucket.label}{' '}
                      <span className="text-[var(--bf-text-muted)]">({bucket.count})</span>
                    </span>
                    <span className="font-numeric text-[var(--bf-text-secondary)]">
                      {fromPriceAmount(bucket.amount)} {currency} · {pct}% of non-void
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bf-bg-subtle)]">
                    <div
                      className={`h-full rounded-full transition-all ${bucket.barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section className="bf-card flex flex-col justify-between p-5 lg:col-span-5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Pending Actions</h2>
            <p className="text-xs text-[var(--bf-text-muted)]">
              Items needing attention across your workspace
            </p>
            <ul className="mt-4 divide-y divide-[var(--bf-border)] text-sm">
              <li className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium">Overdue invoices</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Past scheduled due date</p>
                </div>
                <Link to="/invoices">
                  <StatusBadge tone={overdueInvoices.length > 0 ? 'danger' : 'success'}>
                    {overdueInvoices.length}
                  </StatusBadge>
                </Link>
              </li>
              <li className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium">Accepted quotations</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Ready to convert to invoice</p>
                </div>
                <Link to="/quotations">
                  <StatusBadge tone={acceptedQuotes.length > 0 ? 'success' : 'neutral'}>
                    {acceptedQuotes.length}
                  </StatusBadge>
                </Link>
              </li>
              <li className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium">Draft invoices</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Unsent to customers</p>
                </div>
                <Link to="/invoices">
                  <StatusBadge tone="neutral">{draftInvoices.length}</StatusBadge>
                </Link>
              </li>
              <li className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium">Open leads</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Awaiting qualification</p>
                </div>
                <Link to="/crm/leads">
                  <StatusBadge tone="brand">{activeLeads.length}</StatusBadge>
                </Link>
              </li>
            </ul>
          </div>
        </section>
      </div>

      {/* Recent Invoices & Quotations */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="bf-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--bf-border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Recent Invoices</h2>
            <Link
              to="/invoices"
              className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
            >
              View all →
            </Link>
          </div>
          {allInvoices.length === 0 ? (
            <p className="p-6 text-sm text-[var(--bf-text-muted)]">No invoices issued yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--bf-border)]">
              {allInvoices.slice(0, 5).map((inv) => (
                <li key={inv.id}>
                  <Link
                    to={`/invoices/${inv.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[var(--bf-surface-hover)]"
                  >
                    <div className="min-w-0">
                      <p className="font-numeric text-sm font-medium text-[var(--bf-text)]">
                        {inv.numberPrefix}
                        {String(inv.number).padStart(4, '0')}
                      </p>
                      <p className="truncate text-xs text-[var(--bf-text-muted)]">
                        {customerNameById.get(inv.customerId) ?? 'Customer'} · Due {inv.dueDate}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <StatusBadge tone={INVOICE_TONE[inv.status]}>{inv.status}</StatusBadge>
                      <span className="font-numeric text-sm font-medium">
                        {fromPriceAmount(inv.totalAmount)} {inv.currencyCode}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bf-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--bf-border)] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Recent Quotations</h2>
            <Link
              to="/quotations"
              className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
            >
              View all →
            </Link>
          </div>
          {allQuotations.length === 0 ? (
            <p className="p-6 text-sm text-[var(--bf-text-muted)]">No quotations created yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--bf-border)]">
              {allQuotations.slice(0, 5).map((q) => (
                <li key={q.id}>
                  <Link
                    to={`/quotations/${q.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[var(--bf-surface-hover)]"
                  >
                    <div className="min-w-0">
                      <p className="font-numeric text-sm font-medium text-[var(--bf-text)]">
                        Q-{String(q.number).padStart(4, '0')}
                      </p>
                      <p className="truncate text-xs text-[var(--bf-text-muted)]">
                        {customerNameById.get(q.customerId) ?? 'Customer'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <StatusBadge tone={QUOTATION_TONE[q.status]}>{q.status}</StatusBadge>
                      <span className="font-numeric text-sm font-medium">
                        {fromPriceAmount(q.totalAmount)} {q.currencyCode}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
