import { apiDownloadBlob, apiRequest } from '../../lib/api.ts'
import type { InvoiceStatus } from '../invoicing/api.ts'
import type { PaymentMethod, PaymentStatus } from '../payments/api.ts'

export type ReportDatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'last_quarter'
  | 'this_year'
  | 'last_year'
  | 'custom'

export type ReportGroupBy = 'day' | 'week' | 'month' | 'year'

export type CustomerSortBy =
  | 'totalInvoiced'
  | 'totalCollected'
  | 'outstandingBalance'
  | 'overdueBalance'
  | 'invoiceCount'
  | 'lastTransactionDate'

export type SortDirection = 'asc' | 'desc'

export interface ReportQueryParams {
  preset?: ReportDatePreset
  from?: string
  to?: string
  asOf?: string
  currencyCode?: string
  customerId?: string
  status?: InvoiceStatus
  method?: PaymentMethod
  taxRuleId?: string
  groupBy?: ReportGroupBy
  search?: string
  sortBy?: CustomerSortBy
  sortDir?: SortDirection
  page?: number
  pageSize?: number
}

export interface DateRangeWindow {
  preset: ReportDatePreset
  from: string
  to: string
  timezone: string
}

export interface ComparisonWindow {
  from: string
  to: string
}

export interface PeriodDelta {
  current: number
  previous: number
  deltaAmount: number
  deltaPercent: number | null
}

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface ReportMeta {
  currencyCode: string
  availableCurrencies: string[]
  period: DateRangeWindow
  comparisonPeriod: ComparisonWindow
  generatedAt: string
}

export interface TimeSeriesPoint {
  bucket: string
  amount: number
  count: number
}

export interface OverviewActivityItem {
  id: string
  type: 'invoice' | 'payment' | 'refund'
  reference: string
  customerId: string
  customerName: string
  amount: number
  status: string
  occurredAt: string
}

export interface OverviewReportResponse {
  meta: ReportMeta
  summary: {
    totalInvoiced: PeriodDelta
    totalCollected: PeriodDelta
    outstandingReceivables: number
    overdueReceivables: number
    creditNotesIssuedMemo: number
    invoicesIssuedCount: number
    paidInvoicesCount: number
    outstandingInvoicesCount: number
    overdueInvoicesCount: number
    customerCount: number
    collectionRate: {
      label: string
      numerator: number
      denominator: number
      ratePercent: number | null
    }
  }
  series: {
    groupBy: ReportGroupBy
    revenue: TimeSeriesPoint[]
    collections: TimeSeriesPoint[]
  }
  topCustomers: {
    customerId: string
    customerName: string
    totalInvoiced: number
    totalCollected: number
    outstandingBalance: number
    invoiceCount: number
  }[]
  recentActivity: OverviewActivityItem[]
}

export interface RevenueByCustomerRow {
  customerId: string
  customerName: string
  subtotalAmount: number
  taxTotalAmount: number
  totalAmount: number
  invoiceCount: number
}

export interface RevenueByInvoiceRow {
  invoiceId: string
  invoiceNumber: string
  customerId: string
  customerName: string
  status: InvoiceStatus
  issuedAt: string
  dueDate: string
  subtotalAmount: number
  taxTotalAmount: number
  totalAmount: number
}

export interface TaxCategoryBreakdownRow {
  taxRuleId: string | null
  taxRuleName: string
  taxRateBasisPoints: number
  taxIsInclusive: boolean
  taxableAmount: number
  taxAmount: number
  grossAmount: number
  invoiceCount: number
}

export interface RevenueReportResponse {
  meta: ReportMeta
  summary: {
    invoicedTotal: PeriodDelta
    invoicedSubtotal: number
    invoicedTax: number
    invoiceCount: number
    collectedInPeriod: number
    creditNotesMemo: number
  }
  series: { groupBy: ReportGroupBy; points: TimeSeriesPoint[] }
  breakdowns: {
    byCustomer: RevenueByCustomerRow[]
    byTaxCategory: TaxCategoryBreakdownRow[]
  }
  items: {
    data: RevenueByInvoiceRow[]
    pagination: PaginationMeta
  }
}

export interface CollectionsByMethodRow {
  method: PaymentMethod
  amount: number
  count: number
  sharePercent: number
}

export interface CollectionsByCustomerRow {
  customerId: string
  customerName: string
  netCollected: number
  refundedAmount: number
  paymentCount: number
}

export interface CollectionTransactionRow {
  paymentId: string
  invoiceId: string
  invoiceNumber: string
  customerId: string
  customerName: string
  amount: number
  method: PaymentMethod
  status: PaymentStatus
  paidAt: string
  refundedAt: string | null
  providerReference: string | null
}

export interface CollectionsReportResponse {
  meta: ReportMeta
  summary: {
    netCollections: PeriodDelta
    grossPaymentsReceived: number
    refundTotals: number
    completedTransactionCount: number
    refundCount: number
  }
  series: { groupBy: ReportGroupBy; points: TimeSeriesPoint[] }
  breakdowns: {
    byMethod: CollectionsByMethodRow[]
    byCustomer: CollectionsByCustomerRow[]
  }
  items: {
    data: CollectionTransactionRow[]
    pagination: PaginationMeta
  }
}

export type AgingBucketKey =
  | 'not_yet_due'
  | 'days_1_30'
  | 'days_31_60'
  | 'days_61_90'
  | 'days_90_plus'

export interface AgingBucketRow {
  bucket: AgingBucketKey
  label: string
  invoiceCount: number
  outstandingAmount: number
  sharePercent: number
}

export interface ReceivableInvoiceRow {
  invoiceId: string
  invoiceNumber: string
  customerId: string
  customerName: string
  status: InvoiceStatus
  issuedAt: string
  dueDate: string
  totalAmount: number
  creditedAmount: number
  paidAmount: number
  outstandingAmount: number
  daysOverdue: number
  agingBucket: AgingBucketKey
}

export interface ReceivableCustomerRow {
  customerId: string
  customerName: string
  invoiceCount: number
  outstandingAmount: number
  overdueAmount: number
  notYetDue: number
  days1To30: number
  days31To60: number
  days61To90: number
  days90Plus: number
}

export interface ReceivablesReportResponse {
  meta: Omit<ReportMeta, 'period' | 'comparisonPeriod'> & { asOfDate: string }
  summary: {
    totalOutstanding: number
    overdueBalance: number
    notYetDueBalance: number
    outstandingInvoiceCount: number
    overdueInvoiceCount: number
  }
  breakdowns: {
    byStatus: { status: InvoiceStatus; invoiceCount: number; outstandingAmount: number }[]
    byCustomer: ReceivableCustomerRow[]
  }
  items: {
    data: ReceivableInvoiceRow[]
    pagination: PaginationMeta
  }
}

export interface ReceivablesAgingReportResponse {
  meta: Omit<ReportMeta, 'period' | 'comparisonPeriod'> & { asOfDate: string }
  summary: {
    totalOutstanding: number
    overdueBalance: number
    outstandingInvoiceCount: number
  }
  buckets: AgingBucketRow[]
  byCustomer: ReceivableCustomerRow[]
}

export interface CustomerPerformanceRow {
  customerId: string
  customerName: string
  customerEmail: string | null
  totalInvoiced: number
  totalCollected: number
  outstandingBalance: number
  overdueBalance: number
  invoiceCount: number
  averageInvoiceValue: number
  lastTransactionDate: string | null
}

export interface CustomerPerformanceReportResponse {
  meta: ReportMeta
  summary: {
    totalCustomers: number
    activeCustomersInPeriod: number
    totalInvoiced: number
    totalCollected: number
    totalOutstanding: number
  }
  items: {
    data: CustomerPerformanceRow[]
    pagination: PaginationMeta
  }
}

export interface TaxByInvoiceRow {
  invoiceId: string
  invoiceNumber: string
  customerId: string
  customerName: string
  status: InvoiceStatus
  issuedAt: string
  taxableAmount: number
  taxAmount: number
  grossAmount: number
}

export interface TaxReportResponse {
  meta: ReportMeta
  disclaimer: string
  summary: {
    taxableAmount: number
    taxAmount: number
    grossAmount: number
    invoiceCount: number
  }
  breakdowns: {
    byTaxCategory: TaxCategoryBreakdownRow[]
  }
  items: {
    data: TaxByInvoiceRow[]
    pagination: PaginationMeta
  }
}

export interface ExpensesByCategoryReportRow {
  categoryId: string
  categoryName: string
  totalAmount: number
  count: number
  sharePercent: number
}

export interface ExpensesReportResponse {
  meta: ReportMeta
  summary: {
    moneyCollected: PeriodDelta
    totalExpenses: PeriodDelta
    moneyInMinusMoneyOut: {
      label: 'Money in minus money out'
      amount: number
      previousAmount: number
      deltaAmount: number
      deltaPercent: number | null
    }
    expenseCount: number
  }
  byCategory: ExpensesByCategoryReportRow[]
}

function buildQuery(params: ReportQueryParams = {}): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value))
    }
  }
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export function getOverviewReport(params: ReportQueryParams = {}) {
  return apiRequest<OverviewReportResponse>(`/reports/overview${buildQuery(params)}`, {
    auth: true,
    org: true,
  })
}

export function getRevenueReport(params: ReportQueryParams = {}) {
  return apiRequest<RevenueReportResponse>(`/reports/revenue${buildQuery(params)}`, {
    auth: true,
    org: true,
  })
}

export function getCollectionsReport(params: ReportQueryParams = {}) {
  return apiRequest<CollectionsReportResponse>(`/reports/collections${buildQuery(params)}`, {
    auth: true,
    org: true,
  })
}

export function getReceivablesReport(params: ReportQueryParams = {}) {
  return apiRequest<ReceivablesReportResponse>(`/reports/receivables${buildQuery(params)}`, {
    auth: true,
    org: true,
  })
}

export function getReceivablesAgingReport(params: ReportQueryParams = {}) {
  return apiRequest<ReceivablesAgingReportResponse>(
    `/reports/receivables/aging${buildQuery(params)}`,
    { auth: true, org: true },
  )
}

export function getCustomerPerformanceReport(params: ReportQueryParams = {}) {
  return apiRequest<CustomerPerformanceReportResponse>(
    `/reports/customers${buildQuery(params)}`,
    { auth: true, org: true },
  )
}

export function getTaxReport(params: ReportQueryParams = {}) {
  return apiRequest<TaxReportResponse>(`/reports/taxes${buildQuery(params)}`, {
    auth: true,
    org: true,
  })
}

export function getExpensesReport(params: ReportQueryParams = {}) {
  return apiRequest<ExpensesReportResponse>(`/reports/expenses${buildQuery(params)}`, {
    auth: true,
    org: true,
  })
}

export type ReportExportType =
  | 'revenue'
  | 'collections'
  | 'receivables'
  | 'receivables_aging'
  | 'customers'
  | 'taxes'
  | 'expenses'

export async function exportReportCsv(
  type: ReportExportType,
  params: ReportQueryParams = {},
): Promise<void> {
  const qs = new URLSearchParams()
  qs.set('type', type)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value))
    }
  }
  const { blob, filename } = await apiDownloadBlob(`/reports/export?${qs.toString()}`, {
    auth: true,
    org: true,
    fallbackFilename: `bizflow-${type}.csv`,
  })

  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    URL.revokeObjectURL(url)
  }
}
