import { lazy, Suspense, useEffect, useState } from 'react'
import { Button, Callout } from '@radix-ui/themes'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/PageHeader.tsx'
import { QueryErrorBanner } from '../../components/QueryErrorBanner.tsx'
import { getCurrentOrganization } from '../../features/organizations/api.ts'
import { useCurrentOrganizationRole } from '../../features/organizations/use-current-org-role.ts'
import {
  exportReportCsv,
  getCollectionsReport,
  getCustomerPerformanceReport,
  getExpensesReport,
  getReceivablesAgingReport,
  getReceivablesReport,
  getRevenueReport,
  getTaxReport,
  type CustomerSortBy,
  type PaginationMeta,
  type ReportDatePreset,
  type ReportExportType,
  type SortDirection,
} from '../../features/reports/api.ts'
import { formatReportLabel, formatReportMoney, formatUtcDate } from '../../lib/report-money.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const SingleSeriesBarChart = lazy(() =>
  import('../../features/reports/ReportCharts.tsx').then((m) => ({
    default: m.SingleSeriesBarChart,
  })),
)
const AgingBucketsChart = lazy(() =>
  import('../../features/reports/ReportCharts.tsx').then((m) => ({
    default: m.AgingBucketsChart,
  })),
)

type ReportTab = 'revenue' | 'collections' | 'receivables' | 'customers' | 'taxes' | 'expenses'

const TABS: { id: ReportTab; label: string }[] = [
  { id: 'revenue', label: 'Revenue' },
  { id: 'collections', label: 'Collections' },
  { id: 'receivables', label: 'Receivables' },
  { id: 'customers', label: 'Customers' },
  { id: 'taxes', label: 'Taxes' },
  { id: 'expenses', label: 'Expenses' },
]

const DATE_PRESETS: { value: ReportDatePreset; label: string }[] = [
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'this_quarter', label: 'This quarter' },
  { value: 'last_quarter', label: 'Last quarter' },
  { value: 'this_year', label: 'This year' },
  { value: 'last_year', label: 'Last year' },
  { value: 'this_week', label: 'This week' },
  { value: 'last_week', label: 'Last week' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'custom', label: 'Custom range' },
]

const CUSTOMER_SORTS: { value: CustomerSortBy; label: string }[] = [
  { value: 'totalInvoiced', label: 'Total invoiced' },
  { value: 'totalCollected', label: 'Total collected' },
  { value: 'outstandingBalance', label: 'Outstanding' },
  { value: 'overdueBalance', label: 'Overdue' },
  { value: 'invoiceCount', label: 'Invoice count' },
  { value: 'lastTransactionDate', label: 'Last transaction' },
]

function isValidTab(value: string | null): value is ReportTab {
  return (
    value === 'revenue' ||
    value === 'collections' ||
    value === 'receivables' ||
    value === 'customers' ||
    value === 'taxes' ||
    value === 'expenses'
  )
}

function PaginationBar({
  pagination,
  onPageChange,
}: {
  pagination: PaginationMeta
  onPageChange: (page: number) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--bf-border)] bg-[var(--bf-bg)]/60 px-4 py-3 text-xs text-[var(--bf-text-secondary)]">
      <span>
        Page {pagination.page} of {Math.max(1, pagination.totalPages)} ({pagination.total} total)
      </span>
      <div className="flex items-center gap-2">
        <Button
          size="1"
          variant="soft"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(Math.max(1, pagination.page - 1))}
        >
          Previous
        </Button>
        <Button
          size="1"
          variant="soft"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

function SummaryCard({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="bf-card min-w-0 p-4">
      <div className="text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
        {label}
      </div>
      <div className="font-numeric mt-1.5 break-words text-xl font-semibold text-[var(--bf-text)]">
        {value}
      </div>
      {detail ? <div className="mt-1 text-xs text-[var(--bf-text-secondary)]">{detail}</div> : null}
    </div>
  )
}

function UpdatingNotice({ displayedCurrency }: { displayedCurrency?: string }) {
  return (
    <div
      role="status"
      className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg-subtle)] px-3.5 py-2 text-xs text-[var(--bf-text-secondary)]"
    >
      Updating report…
      {displayedCurrency
        ? ` Showing previous ${displayedCurrency} figures until new data arrives.`
        : ''}
    </div>
  )
}

function CustomRangePrompt({ timezone }: { timezone: string }) {
  return (
    <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
      Select both a From date and a To date ({timezone}) to load this report.
    </div>
  )
}

function ReportsPageContent({ currentOrganizationId }: { currentOrganizationId: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
  })
  const businessTz = organization?.timezone || 'UTC'

  const rawTab = searchParams.get('tab')
  const activeTab: ReportTab = isValidTab(rawTab) ? rawTab : 'revenue'
  const preset = (searchParams.get('preset') as ReportDatePreset | null) ?? 'this_month'
  const from = searchParams.get('from') ?? ''
  const to = searchParams.get('to') ?? ''
  const asOf = searchParams.get('asOf') ?? ''
  const currencyCode = searchParams.get('currency') ?? ''

  // Customer search is intentionally kept in component state (NOT in the URL) and debounced by 300ms.
  const [customerSearch, setCustomerSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [customerSortBy, setCustomerSortBy] = useState<CustomerSortBy>('totalInvoiced')
  const [customerSortDir, setCustomerSortDir] = useState<SortDirection>('desc')
  const [page, setPage] = useState(1)
  const [exportingType, setExportingType] = useState<ReportExportType | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(customerSearch.trim())
    }, 300)
    return () => window.clearTimeout(timer)
  }, [customerSearch])

  const updateUrlParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') {
        next.delete(k)
      } else {
        next.set(k, v)
      }
    }
    setSearchParams(next, { replace: true })
    setPage(1)
  }

  const isCustomRangeIncomplete =
    activeTab !== 'receivables' && preset === 'custom' && (!from || !to)

  const dateParams =
    preset === 'custom'
      ? { preset: 'custom' as const, from: from || undefined, to: to || undefined }
      : { preset }

  const commonQuery = {
    ...dateParams,
    currencyCode: currencyCode || undefined,
    page,
    pageSize: 20,
  }

  const revenueQuery = useQuery({
    queryKey: ['reports', 'revenue', currentOrganizationId, commonQuery],
    queryFn: () => getRevenueReport(commonQuery),
    enabled: !isCustomRangeIncomplete && activeTab === 'revenue',
    placeholderData: keepPreviousData,
    retry: false,
  })

  const collectionsQuery = useQuery({
    queryKey: ['reports', 'collections', currentOrganizationId, commonQuery],
    queryFn: () => getCollectionsReport(commonQuery),
    enabled: !isCustomRangeIncomplete && activeTab === 'collections',
    placeholderData: keepPreviousData,
    retry: false,
  })

  const receivablesParams = {
    asOf: asOf || undefined,
    currencyCode: currencyCode || undefined,
    page,
    pageSize: 20,
  }
  const receivablesQuery = useQuery({
    queryKey: ['reports', 'receivables', currentOrganizationId, receivablesParams],
    queryFn: () => getReceivablesReport(receivablesParams),
    enabled: activeTab === 'receivables',
    placeholderData: keepPreviousData,
    retry: false,
  })
  const agingQuery = useQuery({
    queryKey: ['reports', 'receivables-aging', currentOrganizationId, asOf, currencyCode],
    queryFn: () =>
      getReceivablesAgingReport({
        asOf: asOf || undefined,
        currencyCode: currencyCode || undefined,
      }),
    enabled: activeTab === 'receivables',
    placeholderData: keepPreviousData,
    retry: false,
  })

  const customerParams = {
    ...dateParams,
    currencyCode: currencyCode || undefined,
    search: debouncedSearch || undefined,
    sortBy: customerSortBy,
    sortDir: customerSortDir,
    page,
    pageSize: 20,
  }
  const customersQuery = useQuery({
    queryKey: ['reports', 'customers', currentOrganizationId, customerParams],
    queryFn: () => getCustomerPerformanceReport(customerParams),
    enabled: !isCustomRangeIncomplete && activeTab === 'customers',
    placeholderData: keepPreviousData,
    retry: false,
  })

  const taxesQuery = useQuery({
    queryKey: ['reports', 'taxes', currentOrganizationId, commonQuery],
    queryFn: () => getTaxReport(commonQuery),
    enabled: !isCustomRangeIncomplete && activeTab === 'taxes',
    placeholderData: keepPreviousData,
    retry: false,
  })

  const expensesReportQuery = useQuery({
    queryKey: ['reports', 'expenses', currentOrganizationId, dateParams, currencyCode],
    queryFn: () =>
      getExpensesReport({
        ...dateParams,
        currencyCode: currencyCode || undefined,
      }),
    enabled: !isCustomRangeIncomplete && activeTab === 'expenses',
    placeholderData: keepPreviousData,
    retry: false,
  })

  const activeMeta =
    activeTab === 'revenue'
      ? revenueQuery.data?.meta
      : activeTab === 'collections'
        ? collectionsQuery.data?.meta
        : activeTab === 'receivables'
          ? receivablesQuery.data?.meta
          : activeTab === 'customers'
            ? customersQuery.data?.meta
            : activeTab === 'taxes'
              ? taxesQuery.data?.meta
              : expensesReportQuery.data?.meta

  const baseCurrencies =
    activeMeta?.availableCurrencies && activeMeta.availableCurrencies.length > 0
      ? activeMeta.availableCurrencies
      : activeMeta?.currencyCode
        ? [activeMeta.currencyCode]
        : []

  // Keep showing the chosen currency while loading or after an error
  const availableCurrencies =
    currencyCode && !baseCurrencies.includes(currencyCode)
      ? [currencyCode, ...baseCurrencies]
      : baseCurrencies

  const selectedCurrency = currencyCode || activeMeta?.currencyCode || ''

  const handleExport = async (type: ReportExportType) => {
    setExportingType(type)
    setExportError(null)
    try {
      const params =
        type === 'receivables' || type === 'receivables_aging'
          ? {
              asOf: asOf || undefined,
              currencyCode: currencyCode || undefined,
            }
          : type === 'customers'
            ? {
                ...dateParams,
                currencyCode: currencyCode || undefined,
                search: customerSearch.trim() || undefined,
                sortBy: customerSortBy,
                sortDir: customerSortDir,
              }
            : {
                ...dateParams,
                currencyCode: currencyCode || undefined,
              }
      await exportReportCsv(type, params)
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not export CSV')
    } finally {
      setExportingType(null)
    }
  }

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Finance"
        title="Reports"
        description={`Revenue, collections, receivables aging, customer performance, and tax summaries. All dates are in ${businessTz}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'receivables' ? (
              <>
                <Button
                  variant="soft"
                  disabled={exportingType !== null}
                  onClick={() => void handleExport('receivables')}
                >
                  {exportingType === 'receivables' ? 'Exporting...' : 'Export invoices CSV'}
                </Button>
                <Button
                  variant="soft"
                  disabled={exportingType !== null}
                  onClick={() => void handleExport('receivables_aging')}
                >
                  {exportingType === 'receivables_aging' ? 'Exporting...' : 'Export aging CSV'}
                </Button>
              </>
            ) : (
              <Button
                variant="soft"
                disabled={exportingType !== null || isCustomRangeIncomplete}
                onClick={() => void handleExport(activeTab)}
              >
                {exportingType === activeTab ? 'Exporting...' : 'Export CSV'}
              </Button>
            )}
          </div>
        }
      />

      {exportError ? (
        <Callout.Root color="red" role="alert">
          <Callout.Text>{exportError}</Callout.Text>
        </Callout.Root>
      ) : null}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Report sections"
        className="flex flex-wrap gap-1.5 border-b border-[var(--bf-border)] pb-2"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeTab === t.id}
            onClick={() => updateUrlParams({ tab: t.id })}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === t.id
                ? 'bg-[var(--bf-brand)] text-white'
                : 'text-[var(--bf-text-secondary)] hover:bg-[var(--bf-bg-subtle)] hover:text-[var(--bf-text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters bar */}
      <div className="bf-card flex flex-wrap items-end gap-3 p-4">
        {activeTab === 'receivables' ? (
          <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
            As of date ({businessTz})
            <input
              type="date"
              aria-label="As of date"
              value={asOf}
              onChange={(e) => updateUrlParams({ asOf: e.target.value || null })}
              className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
            />
          </label>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
              Date range ({businessTz})
              <select
                aria-label="Date preset"
                value={preset}
                onChange={(e) => {
                  const nextPreset = e.target.value as ReportDatePreset
                  updateUrlParams({
                    preset: nextPreset,
                    from: nextPreset === 'custom' ? from : null,
                    to: nextPreset === 'custom' ? to : null,
                  })
                }}
                className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
              >
                {DATE_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            {preset === 'custom' ? (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
                  From ({businessTz})
                  <input
                    type="date"
                    aria-label="From date"
                    value={from}
                    onChange={(e) => updateUrlParams({ from: e.target.value || null })}
                    className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
                  To ({businessTz})
                  <input
                    type="date"
                    aria-label="To date"
                    value={to}
                    onChange={(e) => updateUrlParams({ to: e.target.value || null })}
                    className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
                  />
                </label>
              </>
            ) : null}
          </>
        )}

        <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
          Currency
          <select
            aria-label="Currency"
            value={selectedCurrency}
            onChange={(e) => updateUrlParams({ currency: e.target.value || null })}
            className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
          >
            {availableCurrencies.length === 0 ? (
              <option value="">Base currency</option>
            ) : (
              availableCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))
            )}
          </select>
        </label>

        {activeTab === 'customers' ? (
          <>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
              Search customer
              <input
                type="search"
                aria-label="Search customers"
                placeholder="Name or email..."
                value={customerSearch}
                onChange={(e) => {
                  setCustomerSearch(e.target.value)
                  setPage(1)
                }}
                className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
              Sort by
              <select
                aria-label="Sort customers by"
                value={customerSortBy}
                onChange={(e) => {
                  setCustomerSortBy(e.target.value as CustomerSortBy)
                  setPage(1)
                }}
                className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
              >
                {CUSTOMER_SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-[var(--bf-text-secondary)]">
              Direction
              <select
                aria-label="Sort direction"
                value={customerSortDir}
                onChange={(e) => {
                  setCustomerSortDir(e.target.value as SortDirection)
                  setPage(1)
                }}
                className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
              >
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </select>
            </label>
          </>
        ) : null}

        <p className="ml-auto text-xs text-[var(--bf-text-muted)]">All dates are in {businessTz}.</p>
      </div>

      {isCustomRangeIncomplete ? <CustomRangePrompt timezone={businessTz} /> : null}

      {/* REVENUE TAB */}
      {!isCustomRangeIncomplete && activeTab === 'revenue' ? (
        <div className="space-y-6">
          {revenueQuery.isError ? (
            <QueryErrorBanner
              title="Could not load revenue report"
              error={revenueQuery.error}
              onRetry={() => void revenueQuery.refetch()}
            />
          ) : null}
          {revenueQuery.isLoading && !revenueQuery.data ? (
            <div className="bf-card p-6 text-sm text-[var(--bf-text-muted)]">
              Loading revenue report...
            </div>
          ) : null}
          {revenueQuery.data && !revenueQuery.isError ? (
            <>
              {revenueQuery.isFetching && revenueQuery.isPlaceholderData ? (
                <UpdatingNotice displayedCurrency={revenueQuery.data.meta.currencyCode} />
              ) : null}
              <div
                className={
                  revenueQuery.isFetching && revenueQuery.isPlaceholderData
                    ? 'space-y-6 opacity-60 transition-opacity'
                    : 'space-y-6'
                }
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <SummaryCard
                    label="Invoiced Total"
                    value={formatReportMoney(
                      revenueQuery.data.summary.invoicedTotal.current,
                      revenueQuery.data.meta.currencyCode,
                    )}
                    detail={`${revenueQuery.data.summary.invoiceCount} issued invoices`}
                  />
                  <SummaryCard
                    label="Subtotal"
                    value={formatReportMoney(
                      revenueQuery.data.summary.invoicedSubtotal,
                      revenueQuery.data.meta.currencyCode,
                    )}
                  />
                  <SummaryCard
                    label="Tax"
                    value={formatReportMoney(
                      revenueQuery.data.summary.invoicedTax,
                      revenueQuery.data.meta.currencyCode,
                    )}
                  />
                  <SummaryCard
                    label="Collected in Period"
                    value={formatReportMoney(
                      revenueQuery.data.summary.collectedInPeriod,
                      revenueQuery.data.meta.currencyCode,
                    )}
                    detail={`Credit notes memo: ${formatReportMoney(
                      revenueQuery.data.summary.creditNotesMemo,
                      revenueQuery.data.meta.currencyCode,
                    )}`}
                  />
                </div>

                {revenueQuery.data.series.points.length > 0 ? (
                  <div className="bf-card space-y-4 p-5">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">
                      Revenue trend ({revenueQuery.data.series.groupBy}, {businessTz})
                    </h2>
                    <Suspense
                      fallback={<p className="text-xs text-[var(--bf-text-muted)]">Loading chart...</p>}
                    >
                      <SingleSeriesBarChart
                        points={revenueQuery.data.series.points}
                        seriesName="Invoiced"
                        color="#2563eb"
                        currencyCode={revenueQuery.data.meta.currencyCode}
                      />
                    </Suspense>
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-xs">
                        <thead>
                          <tr className="text-[var(--bf-text-muted)]">
                            <th className="py-2 pr-4">Period ({businessTz})</th>
                            <th className="py-2 pr-4">Invoices</th>
                            <th className="py-2">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {revenueQuery.data.series.points.map((pt) => (
                            <tr key={pt.bucket}>
                              <td className="py-2 pr-4">{pt.bucket}</td>
                              <td className="py-2 pr-4">{pt.count}</td>
                              <td className="font-numeric py-2">
                                {formatReportMoney(pt.amount, revenueQuery.data.meta.currencyCode)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}

                <div className="bf-card overflow-hidden">
                  <div className="border-b border-[var(--bf-border)] px-5 py-3">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">
                      Revenue by customer (Top 20)
                    </h2>
                  </div>
                  {revenueQuery.data.breakdowns.byCustomer.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No invoiced revenue in this period.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Invoices</th>
                            <th className="px-4 py-2.5">Subtotal</th>
                            <th className="px-4 py-2.5">Tax</th>
                            <th className="px-4 py-2.5">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {revenueQuery.data.breakdowns.byCustomer.map((row) => (
                            <tr key={row.customerId}>
                              <td className="px-4 py-2.5 font-medium">{row.customerName}</td>
                              <td className="px-4 py-2.5">{row.invoiceCount}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.subtotalAmount,
                                  revenueQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.taxTotalAmount,
                                  revenueQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5 font-medium">
                                {formatReportMoney(
                                  row.totalAmount,
                                  revenueQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bf-card overflow-hidden">
                  <div className="border-b border-[var(--bf-border)] px-5 py-3">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">Invoices</h2>
                  </div>
                  {revenueQuery.data.items.data.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No invoices found for the selected filters.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Invoice</th>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5">Issued ({businessTz})</th>
                            <th className="px-4 py-2.5">Due ({businessTz})</th>
                            <th className="px-4 py-2.5">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {revenueQuery.data.items.data.map((inv) => (
                            <tr key={inv.invoiceId}>
                              <td className="px-4 py-2.5 font-medium">
                                <Link
                                  to={`/invoices/${inv.invoiceId}`}
                                  className="text-[var(--bf-brand)] hover:underline"
                                >
                                  {inv.invoiceNumber}
                                </Link>
                              </td>
                              <td className="px-4 py-2.5">{inv.customerName}</td>
                              <td className="px-4 py-2.5">{formatReportLabel(inv.status)}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatUtcDate(inv.issuedAt, businessTz)}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatUtcDate(inv.dueDate, businessTz)}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  inv.totalAmount,
                                  revenueQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <PaginationBar
                    pagination={revenueQuery.data.items.pagination}
                    onPageChange={setPage}
                  />
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* COLLECTIONS TAB */}
      {!isCustomRangeIncomplete && activeTab === 'collections' ? (
        <div className="space-y-6">
          {collectionsQuery.isError ? (
            <QueryErrorBanner
              title="Could not load collections report"
              error={collectionsQuery.error}
              onRetry={() => void collectionsQuery.refetch()}
            />
          ) : null}
          {collectionsQuery.isLoading && !collectionsQuery.data ? (
            <div className="bf-card p-6 text-sm text-[var(--bf-text-muted)]">
              Loading collections report...
            </div>
          ) : null}
          {collectionsQuery.data && !collectionsQuery.isError ? (
            <>
              {collectionsQuery.isFetching && collectionsQuery.isPlaceholderData ? (
                <UpdatingNotice displayedCurrency={collectionsQuery.data.meta.currencyCode} />
              ) : null}
              <div
                className={
                  collectionsQuery.isFetching && collectionsQuery.isPlaceholderData
                    ? 'space-y-6 opacity-60 transition-opacity'
                    : 'space-y-6'
                }
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <SummaryCard
                    label="Net Collections"
                    value={formatReportMoney(
                      collectionsQuery.data.summary.netCollections.current,
                      collectionsQuery.data.meta.currencyCode,
                    )}
                    detail={`${collectionsQuery.data.summary.completedTransactionCount} completed payments`}
                  />
                  <SummaryCard
                    label="Gross Payments Received"
                    value={formatReportMoney(
                      collectionsQuery.data.summary.grossPaymentsReceived,
                      collectionsQuery.data.meta.currencyCode,
                    )}
                  />
                  <SummaryCard
                    label="Refunds"
                    value={formatReportMoney(
                      collectionsQuery.data.summary.refundTotals,
                      collectionsQuery.data.meta.currencyCode,
                    )}
                    detail={`${collectionsQuery.data.summary.refundCount} refunded`}
                  />
                </div>

                {collectionsQuery.data.series.points.length > 0 ? (
                  <div className="bf-card space-y-4 p-5">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">
                      Collections trend ({collectionsQuery.data.series.groupBy}, {businessTz})
                    </h2>
                    <Suspense
                      fallback={<p className="text-xs text-[var(--bf-text-muted)]">Loading chart...</p>}
                    >
                      <SingleSeriesBarChart
                        points={collectionsQuery.data.series.points}
                        seriesName="Collected"
                        color="#16a34a"
                        currencyCode={collectionsQuery.data.meta.currencyCode}
                      />
                    </Suspense>
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-xs">
                        <thead>
                          <tr className="text-[var(--bf-text-muted)]">
                            <th className="py-2 pr-4">Period ({businessTz})</th>
                            <th className="py-2 pr-4">Payments</th>
                            <th className="py-2">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {collectionsQuery.data.series.points.map((pt) => (
                            <tr key={pt.bucket}>
                              <td className="py-2 pr-4">{pt.bucket}</td>
                              <td className="py-2 pr-4">{pt.count}</td>
                              <td className="font-numeric py-2">
                                {formatReportMoney(
                                  pt.amount,
                                  collectionsQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}

                <div className="bf-card overflow-hidden">
                  <div className="border-b border-[var(--bf-border)] px-5 py-3">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">
                      Collections by customer (Top 20)
                    </h2>
                  </div>
                  {collectionsQuery.data.breakdowns.byCustomer.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No collections recorded in this period.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Payments</th>
                            <th className="px-4 py-2.5">Net Collected</th>
                            <th className="px-4 py-2.5">Refunded</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {collectionsQuery.data.breakdowns.byCustomer.map((row) => (
                            <tr key={row.customerId}>
                              <td className="px-4 py-2.5 font-medium">{row.customerName}</td>
                              <td className="px-4 py-2.5">{row.paymentCount}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.netCollected,
                                  collectionsQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.refundedAmount,
                                  collectionsQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bf-card overflow-hidden">
                  <div className="border-b border-[var(--bf-border)] px-5 py-3">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">Transactions</h2>
                  </div>
                  {collectionsQuery.data.items.data.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No payment transactions in this period.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Invoice</th>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Paid ({businessTz})</th>
                            <th className="px-4 py-2.5">Refunded ({businessTz})</th>
                            <th className="px-4 py-2.5">Method</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {collectionsQuery.data.items.data.map((tx) => (
                            <tr key={tx.paymentId}>
                              <td className="px-4 py-2.5 font-medium">{tx.invoiceNumber}</td>
                              <td className="px-4 py-2.5">{tx.customerName}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatUtcDate(tx.paidAt, businessTz)}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {tx.refundedAt ? formatUtcDate(tx.refundedAt, businessTz) : '—'}
                              </td>
                              <td className="px-4 py-2.5">{formatReportLabel(tx.method)}</td>
                              <td className="px-4 py-2.5">{formatReportLabel(tx.status)}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  tx.amount,
                                  collectionsQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <PaginationBar
                    pagination={collectionsQuery.data.items.pagination}
                    onPageChange={setPage}
                  />
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* RECEIVABLES TAB */}
      {activeTab === 'receivables' ? (
        <div className="space-y-6">
          {receivablesQuery.isError ? (
            <QueryErrorBanner
              title="Could not load receivables report"
              error={receivablesQuery.error}
              onRetry={() => {
                void receivablesQuery.refetch()
                void agingQuery.refetch()
              }}
            />
          ) : agingQuery.isError ? (
            <QueryErrorBanner
              title="Could not load receivables aging"
              error={agingQuery.error}
              onRetry={() => void agingQuery.refetch()}
            />
          ) : null}
          {(receivablesQuery.isLoading && !receivablesQuery.data) ||
          (agingQuery.isLoading && !agingQuery.data) ? (
            <div className="bf-card p-6 text-sm text-[var(--bf-text-muted)]">
              Loading receivables report...
            </div>
          ) : null}
          {receivablesQuery.data &&
          agingQuery.data &&
          !receivablesQuery.isError &&
          !agingQuery.isError ? (
            <>
              {(receivablesQuery.isFetching && receivablesQuery.isPlaceholderData) ||
              (agingQuery.isFetching && agingQuery.isPlaceholderData) ? (
                <UpdatingNotice displayedCurrency={receivablesQuery.data.meta.currencyCode} />
              ) : null}
              <div
                className={
                  (receivablesQuery.isFetching && receivablesQuery.isPlaceholderData) ||
                  (agingQuery.isFetching && agingQuery.isPlaceholderData)
                    ? 'space-y-6 opacity-60 transition-opacity'
                    : 'space-y-6'
                }
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <SummaryCard
                    label="Total Outstanding"
                    value={formatReportMoney(
                      receivablesQuery.data.summary.totalOutstanding,
                      receivablesQuery.data.meta.currencyCode,
                    )}
                    detail={`${receivablesQuery.data.summary.outstandingInvoiceCount} open invoices (as of ${receivablesQuery.data.meta.asOfDate}, ${businessTz})`}
                  />
                  <SummaryCard
                    label="Overdue Balance"
                    value={formatReportMoney(
                      receivablesQuery.data.summary.overdueBalance,
                      receivablesQuery.data.meta.currencyCode,
                    )}
                    detail={`${receivablesQuery.data.summary.overdueInvoiceCount} overdue`}
                  />
                  <SummaryCard
                    label="Not Yet Due"
                    value={formatReportMoney(
                      receivablesQuery.data.summary.notYetDueBalance,
                      receivablesQuery.data.meta.currencyCode,
                    )}
                  />
                </div>

                <div className="bf-card space-y-4 p-5">
                  <h2 className="text-base font-semibold text-[var(--bf-text)]">
                    Receivables aging (as of {agingQuery.data.meta.asOfDate}, {businessTz})
                  </h2>
                  <Suspense
                    fallback={<p className="text-xs text-[var(--bf-text-muted)]">Loading chart...</p>}
                  >
                    <AgingBucketsChart
                      buckets={agingQuery.data.buckets}
                      currencyCode={agingQuery.data.meta.currencyCode}
                    />
                  </Suspense>
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                      <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                        <tr>
                          <th className="px-4 py-2">Bucket</th>
                          <th className="px-4 py-2">Invoices</th>
                          <th className="px-4 py-2">Outstanding</th>
                          <th className="px-4 py-2">Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--bf-border)]">
                        {agingQuery.data.buckets.map((b) => (
                          <tr key={b.bucket}>
                            <td className="px-4 py-2 font-medium">{b.label}</td>
                            <td className="px-4 py-2">{b.invoiceCount}</td>
                            <td className="font-numeric px-4 py-2">
                              {formatReportMoney(
                                b.outstandingAmount,
                                agingQuery.data.meta.currencyCode,
                              )}
                            </td>
                            <td className="font-numeric px-4 py-2">{b.sharePercent.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bf-card overflow-hidden">
                  <div className="border-b border-[var(--bf-border)] px-5 py-3">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">Open invoices</h2>
                  </div>
                  {receivablesQuery.data.items.data.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No open receivables as of {receivablesQuery.data.meta.asOfDate} ({businessTz}).
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Invoice</th>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Due ({businessTz})</th>
                            <th className="px-4 py-2.5">Days overdue</th>
                            <th className="px-4 py-2.5">Outstanding</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {receivablesQuery.data.items.data.map((inv) => (
                            <tr key={inv.invoiceId}>
                              <td className="px-4 py-2.5 font-medium">{inv.invoiceNumber}</td>
                              <td className="px-4 py-2.5">{inv.customerName}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatUtcDate(inv.dueDate, businessTz)}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {inv.daysOverdue > 0 ? inv.daysOverdue : '—'}
                              </td>
                              <td className="font-numeric px-4 py-2.5 font-medium">
                                {formatReportMoney(
                                  inv.outstandingAmount,
                                  receivablesQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <PaginationBar
                    pagination={receivablesQuery.data.items.pagination}
                    onPageChange={setPage}
                  />
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* CUSTOMERS TAB */}
      {!isCustomRangeIncomplete && activeTab === 'customers' ? (
        <div className="space-y-6">
          {customersQuery.isError ? (
            <QueryErrorBanner
              title="Could not load customer performance report"
              error={customersQuery.error}
              onRetry={() => void customersQuery.refetch()}
            />
          ) : null}
          {customersQuery.isLoading && !customersQuery.data ? (
            <div className="bf-card p-6 text-sm text-[var(--bf-text-muted)]">
              Loading customer performance...
            </div>
          ) : null}
          {customersQuery.data && !customersQuery.isError ? (
            <>
              {customersQuery.isFetching && customersQuery.isPlaceholderData ? (
                <UpdatingNotice displayedCurrency={customersQuery.data.meta.currencyCode} />
              ) : null}
              <div
                className={
                  customersQuery.isFetching && customersQuery.isPlaceholderData
                    ? 'space-y-6 opacity-60 transition-opacity'
                    : 'space-y-6'
                }
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <SummaryCard
                    label="Customers"
                    value={String(customersQuery.data.summary.totalCustomers)}
                    detail={`${customersQuery.data.summary.activeCustomersInPeriod} active in period`}
                  />
                  <SummaryCard
                    label="Total Invoiced"
                    value={formatReportMoney(
                      customersQuery.data.summary.totalInvoiced,
                      customersQuery.data.meta.currencyCode,
                    )}
                  />
                  <SummaryCard
                    label="Total Collected"
                    value={formatReportMoney(
                      customersQuery.data.summary.totalCollected,
                      customersQuery.data.meta.currencyCode,
                    )}
                  />
                  <SummaryCard
                    label="Total Outstanding"
                    value={formatReportMoney(
                      customersQuery.data.summary.totalOutstanding,
                      customersQuery.data.meta.currencyCode,
                    )}
                  />
                </div>

                <div className="bf-card overflow-hidden">
                  {customersQuery.data.items.data.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No customers match the current filters.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Invoices</th>
                            <th className="px-4 py-2.5">Invoiced</th>
                            <th className="px-4 py-2.5">Collected</th>
                            <th className="px-4 py-2.5">Outstanding</th>
                            <th className="px-4 py-2.5">Overdue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {customersQuery.data.items.data.map((row) => (
                            <tr key={row.customerId}>
                              <td className="px-4 py-2.5">
                                <div className="font-medium">{row.customerName}</div>
                                {row.customerEmail ? (
                                  <div className="text-xs text-[var(--bf-text-muted)]">
                                    {row.customerEmail}
                                  </div>
                                ) : null}
                              </td>
                              <td className="px-4 py-2.5">{row.invoiceCount}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.totalInvoiced,
                                  customersQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.totalCollected,
                                  customersQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.outstandingBalance,
                                  customersQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.overdueBalance,
                                  customersQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <PaginationBar
                    pagination={customersQuery.data.items.pagination}
                    onPageChange={setPage}
                  />
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* TAXES TAB */}
      {!isCustomRangeIncomplete && activeTab === 'taxes' ? (
        <div className="space-y-6">
          {taxesQuery.isError ? (
            <QueryErrorBanner
              title="Could not load tax report"
              error={taxesQuery.error}
              onRetry={() => void taxesQuery.refetch()}
            />
          ) : null}
          {taxesQuery.isLoading && !taxesQuery.data ? (
            <div className="bf-card p-6 text-sm text-[var(--bf-text-muted)]">
              Loading tax report...
            </div>
          ) : null}
          {taxesQuery.data && !taxesQuery.isError ? (
            <>
              {taxesQuery.isFetching && taxesQuery.isPlaceholderData ? (
                <UpdatingNotice displayedCurrency={taxesQuery.data.meta.currencyCode} />
              ) : null}
              <div
                className={
                  taxesQuery.isFetching && taxesQuery.isPlaceholderData
                    ? 'space-y-6 opacity-60 transition-opacity'
                    : 'space-y-6'
                }
              >
                <Callout.Root color="amber">
                  <Callout.Text>{taxesQuery.data.disclaimer}</Callout.Text>
                </Callout.Root>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <SummaryCard
                    label="Taxable Amount"
                    value={formatReportMoney(
                      taxesQuery.data.summary.taxableAmount,
                      taxesQuery.data.meta.currencyCode,
                    )}
                    detail={`${taxesQuery.data.summary.invoiceCount} issued invoices`}
                  />
                  <SummaryCard
                    label="Tax Amount"
                    value={formatReportMoney(
                      taxesQuery.data.summary.taxAmount,
                      taxesQuery.data.meta.currencyCode,
                    )}
                  />
                  <SummaryCard
                    label="Gross Amount"
                    value={formatReportMoney(
                      taxesQuery.data.summary.grossAmount,
                      taxesQuery.data.meta.currencyCode,
                    )}
                  />
                </div>

                <div className="bf-card overflow-hidden">
                  <div className="border-b border-[var(--bf-border)] px-5 py-3">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">By tax rule</h2>
                  </div>
                  {taxesQuery.data.breakdowns.byTaxCategory.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No tax lines recorded in this period.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Tax rule</th>
                            <th className="px-4 py-2.5">Rate</th>
                            <th className="px-4 py-2.5">Taxable</th>
                            <th className="px-4 py-2.5">Tax</th>
                            <th className="px-4 py-2.5">Gross</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {taxesQuery.data.breakdowns.byTaxCategory.map((row) => (
                            <tr
                              key={`${row.taxRuleId ?? 'none'}-${row.taxRuleName}-${row.taxRateBasisPoints}`}
                            >
                              <td className="px-4 py-2.5 font-medium">{row.taxRuleName}</td>
                              <td className="px-4 py-2.5">
                                {(row.taxRateBasisPoints / 100).toFixed(2)}%
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.taxableAmount,
                                  taxesQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.taxAmount,
                                  taxesQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  row.grossAmount,
                                  taxesQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bf-card overflow-hidden">
                  <div className="border-b border-[var(--bf-border)] px-5 py-3">
                    <h2 className="text-base font-semibold text-[var(--bf-text)]">By invoice</h2>
                  </div>
                  {taxesQuery.data.items.data.length === 0 ? (
                    <p className="p-5 text-sm text-[var(--bf-text-muted)]">
                      No taxed invoices in this period.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--bf-border)] text-left text-sm">
                        <thead className="bg-[var(--bf-bg)]/60 text-xs uppercase text-[var(--bf-text-muted)]">
                          <tr>
                            <th className="px-4 py-2.5">Invoice</th>
                            <th className="px-4 py-2.5">Customer</th>
                            <th className="px-4 py-2.5">Issued ({businessTz})</th>
                            <th className="px-4 py-2.5">Taxable</th>
                            <th className="px-4 py-2.5">Tax</th>
                            <th className="px-4 py-2.5">Gross</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--bf-border)]">
                          {taxesQuery.data.items.data.map((inv) => (
                            <tr key={inv.invoiceId}>
                              <td className="px-4 py-2.5 font-medium">{inv.invoiceNumber}</td>
                              <td className="px-4 py-2.5">{inv.customerName}</td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatUtcDate(inv.issuedAt, businessTz)}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  inv.taxableAmount,
                                  taxesQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  inv.taxAmount,
                                  taxesQuery.data.meta.currencyCode,
                                )}
                              </td>
                              <td className="font-numeric px-4 py-2.5">
                                {formatReportMoney(
                                  inv.grossAmount,
                                  taxesQuery.data.meta.currencyCode,
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <PaginationBar
                    pagination={taxesQuery.data.items.pagination}
                    onPageChange={setPage}
                  />
                </div>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* EXPENSES TAB */}
      {activeTab === 'expenses' ? (
        <div role="tabpanel" className="space-y-6">
          {expensesReportQuery.isError ? (
            <QueryErrorBanner
              title="Could not load expenses report"
              error={expensesReportQuery.error}
              onRetry={() => void expensesReportQuery.refetch()}
            />
          ) : expensesReportQuery.isLoading ? (
            <div className="bf-card p-6 text-sm text-[var(--bf-text-muted)]">
              Loading expenses report...
            </div>
          ) : expensesReportQuery.data ? (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <SummaryCard
                  label="Money collected (net)"
                  value={formatReportMoney(
                    expensesReportQuery.data.summary.moneyCollected.current,
                    expensesReportQuery.data.meta.currencyCode,
                  )}
                  detail="Net of refunds in period"
                />
                <SummaryCard
                  label="Expenses"
                  value={formatReportMoney(
                    expensesReportQuery.data.summary.totalExpenses.current,
                    expensesReportQuery.data.meta.currencyCode,
                  )}
                  detail={`${expensesReportQuery.data.summary.expenseCount} recorded expenses`}
                />
                <SummaryCard
                  label={expensesReportQuery.data.summary.moneyInMinusMoneyOut.label}
                  value={formatReportMoney(
                    expensesReportQuery.data.summary.moneyInMinusMoneyOut.amount,
                    expensesReportQuery.data.meta.currencyCode,
                  )}
                  detail="Money collected minus recorded expenses"
                />
              </div>

              <div className="bf-card overflow-hidden">
                <div className="border-b border-[var(--bf-border)] px-4 py-3">
                  <h2 className="text-sm font-semibold text-[var(--bf-text)]">
                    Expenses by category
                  </h2>
                </div>
                {expensesReportQuery.data.byCategory.length === 0 ? (
                  <div className="p-6 text-sm text-[var(--bf-text-muted)]">
                    No recorded expenses for {expensesReportQuery.data.meta.currencyCode} in this
                    period.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-[var(--bf-border)] bg-[var(--bf-bg)]/60 text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
                          <th className="px-4 py-2.5">Category</th>
                          <th className="px-4 py-2.5 text-right">Count</th>
                          <th className="px-4 py-2.5 text-right">Share</th>
                          <th className="px-4 py-2.5 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--bf-border)]">
                        {expensesReportQuery.data.byCategory.map((row) => (
                          <tr key={row.categoryId}>
                            <td className="px-4 py-2.5 font-medium text-[var(--bf-text)]">
                              {row.categoryName}
                            </td>
                            <td className="font-numeric px-4 py-2.5 text-right text-[var(--bf-text-secondary)]">
                              {row.count}
                            </td>
                            <td className="font-numeric px-4 py-2.5 text-right text-[var(--bf-text-secondary)]">
                              {row.sharePercent.toFixed(1)}%
                            </td>
                            <td className="font-numeric px-4 py-2.5 text-right font-medium text-[var(--bf-text)]">
                              {formatReportMoney(
                                row.totalAmount,
                                expensesReportQuery.data.meta.currencyCode,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function ReportsPage() {
  const currentOrganizationId = useOrganizationStore((s) => s.currentOrganizationId)
  const {
    role,
    canViewReports,
    isLoading: roleLoading,
    isError: roleIsError,
    error: roleError,
    refetch: refetchRole,
  } = useCurrentOrganizationRole()
  const [searchParams, setSearchParams] = useSearchParams()
  const [trackedOrgId, setTrackedOrgId] = useState<string | null>(currentOrganizationId)
  const [pendingClearCurrencyOrg, setPendingClearCurrencyOrg] = useState<string | null>(null)

  if (trackedOrgId !== currentOrganizationId) {
    setTrackedOrgId(currentOrganizationId)
    if (trackedOrgId !== null && currentOrganizationId !== null && searchParams.has('currency')) {
      setPendingClearCurrencyOrg(currentOrganizationId)
    }
  } else if (pendingClearCurrencyOrg !== null && !searchParams.has('currency')) {
    setPendingClearCurrencyOrg(null)
  }

  const isWaitingCurrencyClear =
    pendingClearCurrencyOrg === currentOrganizationId && searchParams.has('currency')

  useEffect(() => {
    if (isWaitingCurrencyClear) {
      const next = new URLSearchParams(searchParams)
      next.delete('currency')
      setSearchParams(next, { replace: true })
    }
  }, [isWaitingCurrencyClear, searchParams, setSearchParams])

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
        <PageHeader eyebrow="Finance" title="Reports" description="Financial reporting and summaries." />
        <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>
      </div>
    )
  }

  if (roleIsError || role === null) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Finance" title="Reports" description="Financial reporting and summaries." />
        <QueryErrorBanner
          title="Could not verify workspace permissions"
          error={roleError ?? new Error('Unable to verify your role in this organization')}
          onRetry={() => void refetchRole()}
        />
      </div>
    )
  }

  if (!canViewReports) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Finance" title="Reports" description="Financial reporting and summaries." />
        <Callout.Root color="amber" role="alert">
          <Callout.Text>
            You do not have access to Reports. Only organization owners and admins can view
            financial reports.
          </Callout.Text>
        </Callout.Root>
      </div>
    )
  }

  if (isWaitingCurrencyClear) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Finance" title="Reports" description="Financial reporting and summaries." />
        <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>
      </div>
    )
  }

  return (
    <ReportsPageContent
      key={currentOrganizationId}
      currentOrganizationId={currentOrganizationId}
    />
  )
}
