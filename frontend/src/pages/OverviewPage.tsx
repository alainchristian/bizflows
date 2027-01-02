import { Button } from '@radix-ui/themes'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CustomerAnswersCard } from '../components/CustomerAnswersCard.tsx'
import { MetricStrip } from '../components/MetricStrip.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import { StatusBadge, type StatusTone } from '../components/StatusBadge.tsx'
import { listCustomers, listLeads } from '../features/crm/api.ts'
import { listInvoices, type InvoiceStatus } from '../features/invoicing/api.ts'
import { getCurrentOrganization } from '../features/organizations/api.ts'
import { useCurrentOrganizationRole } from '../features/organizations/use-current-org-role.ts'
import { useOrganizationWriteAccess } from '../features/organizations/use-organization-write-access.ts'
import { listPayments } from '../features/payments/api.ts'
import { listQuotations, type QuotationStatus } from '../features/quotations/api.ts'
import { getOverviewReport, type OverviewReportResponse } from '../features/reports/api.ts'
import { formatReportLabel, formatReportMoney, formatUtcDate } from '../lib/report-money.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

const RevenueCollectionsChart = lazy(() =>
  import('../features/reports/ReportCharts.tsx').then((m) => ({
    default: m.RevenueCollectionsChart,
  })),
)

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

function formatDeltaDetail(deltaPercent: number | null, fallback: string): string {
  if (deltaPercent === null) return fallback
  const sign = deltaPercent > 0 ? '+' : ''
  return `${sign}${deltaPercent.toFixed(1)}% vs prior period`
}

function buildChartRows(overview: OverviewReportResponse) {
  const byBucket = new Map<string, { bucket: string; invoiced: number; collected: number }>()
  for (const pt of overview.series.revenue) {
    byBucket.set(pt.bucket, { bucket: pt.bucket, invoiced: pt.amount, collected: 0 })
  }
  for (const pt of overview.series.collections) {
    const existing = byBucket.get(pt.bucket)
    if (existing) {
      existing.collected = pt.amount
    } else {
      byBucket.set(pt.bucket, { bucket: pt.bucket, invoiced: 0, collected: pt.amount })
    }
  }
  return [...byBucket.values()].sort((a, b) => a.bucket.localeCompare(b.bucket))
}

function OwnerAdminDashboard({
  currentOrganizationId,
}: {
  currentOrganizationId: string
}) {
  const navigate = useNavigate()
  const [selectedCurrency, setSelectedCurrency] = useState<string>('')
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()

  const organizationQuery = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
  })
  const overviewQuery = useQuery({
    queryKey: ['reports', 'overview', currentOrganizationId, selectedCurrency],
    queryFn: () =>
      getOverviewReport({
        preset: 'this_month',
        currencyCode: selectedCurrency || undefined,
      }),
    placeholderData: keepPreviousData,
  })
  const quotationsQuery = useQuery({
    queryKey: ['quotations', currentOrganizationId],
    queryFn: listQuotations,
  })
  const leadsQuery = useQuery({
    queryKey: ['crm', 'leads', currentOrganizationId],
    queryFn: listLeads,
  })
  const customersQuery = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
  })

  const queries = [organizationQuery, overviewQuery, quotationsQuery, leadsQuery, customersQuery]
  const failedQuery = queries.find((q) => q.isError)
  const isInitialLoading =
    organizationQuery.isLoading ||
    (overviewQuery.isLoading && !overviewQuery.data) ||
    quotationsQuery.isLoading ||
    leadsQuery.isLoading ||
    customersQuery.isLoading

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
          description="Financial reporting summary, active pipeline, and recent activity."
        />
        <p className="text-sm text-[var(--bf-text-muted)]">Loading dashboard...</p>
      </div>
    )
  }

  if (failedQuery || !overviewQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Dashboard"
          title="Operational Dashboard"
          description="Financial reporting summary, active pipeline, and recent activity."
        />
        <QueryErrorBanner
          title="Could not load dashboard data"
          error={failedQuery?.error ?? new Error('Unable to load overview report')}
          onRetry={retryFailed}
        />
      </div>
    )
  }

  const organization = organizationQuery.data
  const overview = overviewQuery.data
  // Always use the currency of the currently displayed figures so old figures are never labeled with a new currency
  const displayedCurrency = overview.meta.currencyCode
  const isUpdatingCurrency = overviewQuery.isFetching && overviewQuery.isPlaceholderData
  const baseCurrencies =
    overview.meta.availableCurrencies.length > 0
      ? overview.meta.availableCurrencies
      : [displayedCurrency]
  const availableCurrencies =
    selectedCurrency && !baseCurrencies.includes(selectedCurrency)
      ? [selectedCurrency, ...baseCurrencies]
      : baseCurrencies

  const allQuotations = quotationsQuery.data ?? []
  const allLeads = leadsQuery.data ?? []
  const allCustomers = customersQuery.data ?? []
  const customerNameById = new Map(allCustomers.map((c) => [c.id, c.name]))

  const currencyOpenQuotes = allQuotations.filter(
    (q) => (q.status === 'draft' || q.status === 'sent') && q.currencyCode === displayedCurrency,
  )
  const openQuotesAmount = currencyOpenQuotes.reduce((sum, q) => sum + q.totalAmount, 0)
  const acceptedQuotes = allQuotations.filter((q) => q.status === 'accepted')
  const activeLeads = allLeads.filter((l) => l.status !== 'converted' && l.status !== 'lost')

  const chartRows = buildChartRows(overview)
  const activeTopCustomers = overview.topCustomers.filter(
    (c) => c.totalInvoiced !== 0 || c.totalCollected !== 0 || c.outstandingBalance !== 0,
  )
  const collectionRateText =
    overview.summary.collectionRate.ratePercent === null
      ? '—'
      : `${overview.summary.collectionRate.ratePercent.toFixed(1)}%`

  const businessTz = overview.meta.period.timezone || organization?.timezone || 'UTC'

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow={organization ? `${organization.name} · ${organization.baseCurrency}` : 'Dashboard'}
        title="Operational Dashboard"
        description={`This month (${overview.meta.period.from} to ${overview.meta.period.to}, ${businessTz}). Showing ${displayedCurrency} amounts only.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-[var(--bf-text-secondary)]">
              <span>Currency</span>
              <select
                aria-label="Dashboard currency"
                value={selectedCurrency || displayedCurrency}
                onChange={(e) => setSelectedCurrency(e.target.value)}
                className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--bf-text)]"
              >
                {availableCurrencies.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="outline" color="gray" onClick={() => navigate('/reports')}>
              Reports
            </Button>
            <Button
              variant="outline"
              color="gray"
              disabled={!canWrite}
              title={writeDisabledReason}
              onClick={() => navigate('/quotations/new')}
            >
              New quotation
            </Button>
            <Button
              disabled={!canWrite}
              title={writeDisabledReason}
              onClick={() => navigate('/invoices/new')}
            >
              New invoice
            </Button>
          </div>
        }
      />

      {isUpdatingCurrency ? (
        <div
          role="status"
          className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg-subtle)] px-3.5 py-2 text-xs text-[var(--bf-text-secondary)]"
        >
          Updating figures for {selectedCurrency || displayedCurrency}… Showing previous{' '}
          {displayedCurrency} figures until new data arrives.
        </div>
      ) : null}

      <div className={isUpdatingCurrency ? 'space-y-6 opacity-60 transition-opacity' : 'space-y-6'}>
        <MetricStrip
          items={[
            {
              label: 'Total Invoiced',
              value: formatReportMoney(overview.summary.totalInvoiced.current, displayedCurrency),
              detail: formatDeltaDetail(
                overview.summary.totalInvoiced.deltaPercent,
                `${overview.summary.invoicesIssuedCount} issued`,
              ),
            },
            {
              label: 'Total Collected',
              value: formatReportMoney(overview.summary.totalCollected.current, displayedCurrency),
              detail: `Collection rate: ${collectionRateText}`,
              accent: 'success',
            },
            {
              label: 'Outstanding Receivables',
              value: formatReportMoney(overview.summary.outstandingReceivables, displayedCurrency),
              detail: `${overview.summary.outstandingInvoicesCount} open · ${formatReportMoney(overview.summary.overdueReceivables, displayedCurrency)} overdue`,
              accent: overview.summary.overdueReceivables > 0 ? 'danger' : 'brand',
            },
            {
              label: `Open Quotations (${displayedCurrency})`,
              value: formatReportMoney(openQuotesAmount, displayedCurrency),
              detail: `${acceptedQuotes.length} accepted · ${activeLeads.length} active leads`,
            },
          ]}
        />

        <CustomerAnswersCard
          organizationId={currentOrganizationId}
          timezone={businessTz}
          canWrite={canWrite}
          writeDisabledReason={writeDisabledReason}
        />

        {/* Revenue vs Collections Chart + Table companion */}
        <section className="bf-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--bf-text)]">
                Revenue &amp; Collections ({displayedCurrency})
              </h2>
              <p className="text-xs text-[var(--bf-text-muted)]">
                Period: {overview.meta.period.from} to {overview.meta.period.to} ({businessTz}) · Grouped by{' '}
                {overview.series.groupBy}
              </p>
            </div>
            <Link
              to={`/reports?tab=revenue&currency=${encodeURIComponent(displayedCurrency)}`}
              className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
            >
              Full revenue report →
            </Link>
          </div>

          {chartRows.length === 0 ? (
            <p className="mt-4 text-sm text-[var(--bf-text-muted)]">
              No invoiced or collected activity in {displayedCurrency} for this period.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <Suspense
                fallback={
                  <div className="flex h-64 items-center justify-center text-xs text-[var(--bf-text-muted)]">
                    Loading chart...
                  </div>
                }
              >
                <RevenueCollectionsChart
                  revenue={overview.series.revenue}
                  collections={overview.series.collections}
                  currencyCode={displayedCurrency}
                />
              </Suspense>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] text-left text-xs">
                  <thead className="border-b border-[var(--bf-border)] text-[var(--bf-text-muted)]">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Period ({businessTz})</th>
                      <th className="px-3 py-2 text-right font-medium">Invoiced</th>
                      <th className="py-2 pl-3 text-right font-medium">Collected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bf-border)]">
                    {chartRows.map((row) => (
                      <tr key={row.bucket}>
                        <td className="font-numeric py-2 pr-3 text-[var(--bf-text)]">{row.bucket}</td>
                        <td className="font-numeric px-3 py-2 text-right text-[var(--bf-text)]">
                          {formatReportMoney(row.invoiced, displayedCurrency)}
                        </td>
                        <td className="font-numeric py-2 pl-3 text-right text-[var(--bf-text)]">
                          {formatReportMoney(row.collected, displayedCurrency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {/* Top 5 Customers + Recent Activity */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="bf-card min-w-0 p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--bf-text)]">
                  Top 5 customers ({displayedCurrency})
                </h2>
                <p className="text-xs text-[var(--bf-text-muted)]">
                  Ranked by invoiced amount in the selected period
                </p>
              </div>
              <Link
                to={`/reports?tab=customers&currency=${encodeURIComponent(displayedCurrency)}`}
                className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
              >
                All customers →
              </Link>
            </div>

            {activeTopCustomers.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--bf-text-muted)]">
                No customer billing in {displayedCurrency} for this period.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[440px] text-left text-xs">
                  <thead className="border-b border-[var(--bf-border)] text-[var(--bf-text-muted)]">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Customer</th>
                      <th className="px-3 py-2 text-right font-medium">Invoiced</th>
                      <th className="px-3 py-2 text-right font-medium">Collected</th>
                      <th className="py-2 pl-3 text-right font-medium">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--bf-border)]">
                    {activeTopCustomers.map((c) => (
                      <tr key={c.customerId}>
                        <td className="py-2.5 pr-3 font-medium text-[var(--bf-text)]">
                          <Link
                            to={`/crm/customers/${c.customerId}`}
                            className="hover:text-[var(--bf-brand)] hover:underline"
                          >
                            {c.customerName}
                          </Link>
                        </td>
                        <td className="font-numeric px-3 py-2.5 text-right text-[var(--bf-text)]">
                          {formatReportMoney(c.totalInvoiced, displayedCurrency)}
                        </td>
                        <td className="font-numeric px-3 py-2.5 text-right text-[var(--bf-text-secondary)]">
                          {formatReportMoney(c.totalCollected, displayedCurrency)}
                        </td>
                        <td className="font-numeric py-2.5 pl-3 text-right text-[var(--bf-text)]">
                          {formatReportMoney(c.outstandingBalance, displayedCurrency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bf-card min-w-0 p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--bf-text)]">Recent Activity</h2>
                <p className="text-xs text-[var(--bf-text-muted)]">
                  Latest {displayedCurrency} invoices, payments, and refunds
                </p>
              </div>
            </div>

            {overview.recentActivity.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--bf-text-muted)]">
                No recent {displayedCurrency} activity.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--bf-border)]">
                {overview.recentActivity.map((item) => (
                  <li
                    key={`${item.type}-${item.id}`}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[var(--bf-text)]">
                        {item.reference} · {item.customerName}
                      </p>
                      <p className="text-[11px] text-[var(--bf-text-muted)]">
                        {formatReportLabel(item.type)} · {formatUtcDate(item.occurredAt, businessTz)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge tone={item.type === 'refund' ? 'danger' : 'neutral'}>
                        {formatReportLabel(item.status)}
                      </StatusBadge>
                      <span className="font-numeric text-xs font-medium text-[var(--bf-text)]">
                        {formatReportMoney(item.amount, displayedCurrency)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Pipeline: Quotations & Leads */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
                        <StatusBadge tone={QUOTATION_TONE[q.status]}>
                          {formatReportLabel(q.status)}
                        </StatusBadge>
                        <span className="font-numeric text-sm font-medium">
                          {formatReportMoney(q.totalAmount, q.currencyCode)}
                        </span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="bf-card p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--bf-text)]">Pipeline Summary</h2>
                <p className="text-xs text-[var(--bf-text-muted)]">
                  Quotations and leads across your workspace
                </p>
              </div>
              <Link
                to="/crm/leads"
                className="text-xs font-medium text-[var(--bf-brand)] hover:underline"
              >
                View leads →
              </Link>
            </div>
            <ul className="mt-4 divide-y divide-[var(--bf-border)] text-sm">
              <li className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium">Open leads</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Awaiting qualification</p>
                </div>
                <Link to="/crm/leads">
                  <StatusBadge tone="brand">{activeLeads.length}</StatusBadge>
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
                  <p className="font-medium">Overdue invoices ({displayedCurrency})</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Past scheduled due date</p>
                </div>
                <Link to="/invoices">
                  <StatusBadge
                    tone={overview.summary.overdueInvoicesCount > 0 ? 'danger' : 'success'}
                  >
                    {overview.summary.overdueInvoicesCount}
                  </StatusBadge>
                </Link>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}

function MemberDashboard({ currentOrganizationId }: { currentOrganizationId: string }) {
  const navigate = useNavigate()
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()

  const organizationQuery = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
  })
  const invoicesQuery = useQuery({
    queryKey: ['invoices', currentOrganizationId],
    queryFn: listInvoices,
  })
  const quotationsQuery = useQuery({
    queryKey: ['quotations', currentOrganizationId],
    queryFn: listQuotations,
  })
  const leadsQuery = useQuery({
    queryKey: ['crm', 'leads', currentOrganizationId],
    queryFn: listLeads,
  })
  const customersQuery = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
  })
  const paymentsQuery = useQuery({
    queryKey: ['payments', currentOrganizationId],
    queryFn: listPayments,
  })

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
  const baseCurrency = organization?.baseCurrency ?? ''
  const customerNameById = new Map(allCustomers.map((c) => [c.id, c.name]))

  // Filter strictly to baseCurrency so amounts from different currencies are never added together
  const baseInvoices = allInvoices.filter((i) => i.currencyCode === baseCurrency)
  const basePayments = allPayments.filter((p) => p.currencyCode === baseCurrency)
  const baseQuotations = allQuotations.filter((q) => q.currencyCode === baseCurrency)

  const issuedInvoices = baseInvoices.filter((i) => i.status !== 'draft' && i.status !== 'void')
  const nonVoidInvoices = baseInvoices.filter((i) => i.status !== 'void')
  const completedPayments = basePayments.filter((p) => p.status === 'completed')

  const collectedCents = completedPayments.reduce((sum, p) => sum + p.amount, 0)
  const totalBilledCents = issuedInvoices.reduce((sum, i) => sum + i.totalAmount, 0)
  const nonVoidTotalCents = nonVoidInvoices.reduce((sum, i) => sum + i.totalAmount, 0)
  const outstandingCents = issuedInvoices.reduce((sum, inv) => sum + inv.balanceDue, 0)
  const overdueInvoices = issuedInvoices.filter((i) => i.status === 'overdue')
  const openQuotesCents = baseQuotations
    .filter((q) => q.status === 'draft' || q.status === 'sent')
    .reduce((sum, q) => sum + q.totalAmount, 0)
  const activeLeads = allLeads.filter((l) => l.status !== 'converted' && l.status !== 'lost')

  const statusBuckets: { label: string; count: number; amount: number; barColor: string }[] = [
    {
      label: 'Paid',
      count: baseInvoices.filter((i) => i.status === 'paid').length,
      amount: baseInvoices.filter((i) => i.status === 'paid').reduce((s, i) => s + i.totalAmount, 0),
      barColor: 'bg-[var(--bf-success)]',
    },
    {
      label: 'Issued / Open',
      count: baseInvoices.filter((i) => i.status === 'sent' || i.status === 'partially_paid').length,
      amount: baseInvoices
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
      count: baseInvoices.filter((i) => i.status === 'draft').length,
      amount: baseInvoices.filter((i) => i.status === 'draft').reduce((s, i) => s + i.totalAmount, 0),
      barColor: 'bg-[var(--bf-border-strong)]',
    },
  ]

  const acceptedQuotes = allQuotations.filter((q) => q.status === 'accepted')
  const draftInvoices = allInvoices.filter((i) => i.status === 'draft')

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow={organization ? `${organization.name} · ${baseCurrency}` : 'Dashboard'}
        title="Operational Dashboard"
        description={`Money totals count base currency only (${baseCurrency}). Other currencies are excluded from totals.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              color="gray"
              disabled={!canWrite}
              title={writeDisabledReason}
              onClick={() => navigate('/quotations/new')}
            >
              New quotation
            </Button>
            <Button
              disabled={!canWrite}
              title={writeDisabledReason}
              onClick={() => navigate('/invoices/new')}
            >
              New invoice
            </Button>
          </div>
        }
      />

      <MetricStrip
        items={[
          {
            label: 'Total Billed',
            value: formatReportMoney(totalBilledCents, baseCurrency),
            detail: `${issuedInvoices.length} issued invoices · Base currency only (${baseCurrency})`,
          },
          {
            label: 'Payments Collected',
            value: formatReportMoney(collectedCents, baseCurrency),
            detail: `${completedPayments.length} completed payments · ${baseCurrency} only`,
            accent: 'success',
          },
          {
            label: 'Outstanding Balance',
            value: formatReportMoney(outstandingCents, baseCurrency),
            detail: `${overdueInvoices.length} overdue · ${baseCurrency} only`,
            accent: overdueInvoices.length > 0 ? 'danger' : 'brand',
          },
          {
            label: 'Open Quotations',
            value: formatReportMoney(openQuotesCents, baseCurrency),
            detail: `${acceptedQuotes.length} accepted · ${activeLeads.length} leads · ${baseCurrency} only`,
          },
        ]}
      />

      <CustomerAnswersCard
        organizationId={currentOrganizationId}
        timezone={organization?.timezone ?? 'UTC'}
        canWrite={canWrite}
        writeDisabledReason={writeDisabledReason}
      />

      {/* Billing Distribution + Pending Actions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="bf-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--bf-text)]">
                Invoice Status Distribution
              </h2>
              <p className="text-xs text-[var(--bf-text-muted)]">
                Share of non-void invoice totals (base currency only: {baseCurrency}); drafts
                excluded from Total Billed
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
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-medium text-[var(--bf-text)]">
                      {bucket.label}{' '}
                      <span className="text-[var(--bf-text-muted)]">({bucket.count})</span>
                    </span>
                    <span className="font-numeric text-[var(--bf-text-secondary)]">
                      {formatReportMoney(bucket.amount, baseCurrency)} · {pct}% of non-void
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
                  <p className="font-medium">Overdue invoices ({baseCurrency})</p>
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
                  <p className="text-xs text-[var(--bf-text-muted)]">Not issued yet</p>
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
                      <StatusBadge tone={INVOICE_TONE[inv.status]}>
                        {formatReportLabel(inv.status)}
                      </StatusBadge>
                      <span className="font-numeric text-sm font-medium">
                        {formatReportMoney(inv.totalAmount, inv.currencyCode)}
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
                      <StatusBadge tone={QUOTATION_TONE[q.status]}>
                        {formatReportLabel(q.status)}
                      </StatusBadge>
                      <span className="font-numeric text-sm font-medium">
                        {formatReportMoney(q.totalAmount, q.currencyCode)}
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

export function OverviewPage() {
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const {
    role,
    canViewReports,
    isLoading: roleLoading,
    isError: roleIsError,
    error: roleError,
    refetch: refetchRole,
  } = useCurrentOrganizationRole()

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

  if (roleLoading) {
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

  if (roleIsError || role === null) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Dashboard"
          title="Operational Dashboard"
          description="Real-time financial position across billing, quotations, and active pipeline."
        />
        <QueryErrorBanner
          title="Could not load workspace permissions"
          error={roleError ?? new Error('Unable to verify your role in this organization')}
          onRetry={() => void refetchRole()}
        />
      </div>
    )
  }

  if (canViewReports) {
    return (
      <OwnerAdminDashboard
        key={currentOrganizationId}
        currentOrganizationId={currentOrganizationId}
      />
    )
  }

  return (
    <MemberDashboard
      key={currentOrganizationId}
      currentOrganizationId={currentOrganizationId}
    />
  )
}
