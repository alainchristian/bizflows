import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { ReportsPage } from './ReportsPage.tsx'

vi.mock('../../features/organizations/api.ts', () => ({
  listMyOrganizations: vi.fn(),
  getCurrentOrganization: vi.fn().mockResolvedValue({
    id: 'org-1',
    name: 'Demo',
    countryCode: 'US',
    baseCurrency: 'USD',
    timezone: 'UTC',
    status: 'active',
  }),
}))

vi.mock('../../features/reports/api.ts', () => ({
  exportReportCsv: vi.fn(),
  getRevenueReport: vi.fn(),
  getCollectionsReport: vi.fn(),
  getReceivablesReport: vi.fn(),
  getReceivablesAgingReport: vi.fn(),
  getCustomerPerformanceReport: vi.fn(),
  getTaxReport: vi.fn(),
}))

vi.mock('../../features/reports/ReportCharts.tsx', () => ({
  SingleSeriesBarChart: ({ seriesName }: { seriesName: string }) => (
    <div data-testid="single-series-chart">{seriesName}</div>
  ),
  AgingBucketsChart: () => <div data-testid="aging-buckets-chart" />,
}))

import { listMyOrganizations } from '../../features/organizations/api.ts'
import {
  exportReportCsv,
  getCollectionsReport,
  getCustomerPerformanceReport,
  getReceivablesAgingReport,
  getReceivablesReport,
  getRevenueReport,
  getTaxReport,
  type CollectionsReportResponse,
  type CustomerPerformanceReportResponse,
  type ReceivablesAgingReportResponse,
  type ReceivablesReportResponse,
  type RevenueReportResponse,
  type TaxReportResponse,
} from '../../features/reports/api.ts'

const ORG_ID = 'org-1'

function LocationDisplay() {
  const loc = useLocation()
  return <div data-testid="location-search">{loc.search}</div>
}

function renderReports(initialEntry = '/reports') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationDisplay />
          <ReportsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

const baseMeta = (currencyCode = 'USD') => ({
  currencyCode,
  availableCurrencies: ['USD', 'RWF'],
  period: { preset: 'this_month' as const, from: '2026-12-01', to: '2026-12-31', timezone: 'UTC' as const },
  comparisonPeriod: { from: '2026-11-01', to: '2026-11-30' },
  generatedAt: '2026-12-20T00:00:00.000Z',
})

const revenueFixture: RevenueReportResponse = {
  meta: baseMeta('USD'),
  summary: {
    invoicedTotal: { current: 118000, previous: 100000, deltaAmount: 18000, deltaPercent: 18 },
    invoicedSubtotal: 100000,
    invoicedTax: 18000,
    invoiceCount: 2,
    collectedInPeriod: 80000,
    creditNotesMemo: 0,
  },
  series: {
    groupBy: 'month',
    points: [{ bucket: '2026-12', amount: 118000, count: 2 }],
  },
  breakdowns: {
    byCustomer: [
      {
        customerId: 'c1',
        customerName: 'Kigali Traders',
        subtotalAmount: 100000,
        taxTotalAmount: 18000,
        totalAmount: 118000,
        invoiceCount: 2,
      },
    ],
    byTaxCategory: [],
  },
  items: {
    data: [
      {
        invoiceId: 'inv-1',
        invoiceNumber: 'INV-0001',
        customerId: 'c1',
        customerName: 'Kigali Traders',
        status: 'sent',
        issuedAt: '2026-12-05T00:00:00.000Z',
        dueDate: '2026-12-25',
        subtotalAmount: 100000,
        taxTotalAmount: 18000,
        totalAmount: 118000,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  },
}

const collectionsFixture: CollectionsReportResponse = {
  meta: baseMeta('USD'),
  summary: {
    netCollections: { current: 80000, previous: 50000, deltaAmount: 30000, deltaPercent: 60 },
    grossPaymentsReceived: 90000,
    refundTotals: 10000,
    completedTransactionCount: 2,
    refundCount: 1,
  },
  series: {
    groupBy: 'month',
    points: [{ bucket: '2026-12', amount: 80000, count: 2 }],
  },
  breakdowns: {
    byMethod: [{ method: 'bank_transfer', count: 2, amount: 90000, sharePercent: 100 }],
    byCustomer: [
      {
        customerId: 'c1',
        customerName: 'Kigali Traders',
        netCollected: 80000,
        refundedAmount: 10000,
        paymentCount: 2,
      },
    ],
  },
  items: {
    data: [
      {
        paymentId: 'p1',
        invoiceId: 'inv-1',
        invoiceNumber: 'INV-0001',
        customerId: 'c1',
        customerName: 'Kigali Traders',
        method: 'bank_transfer',
        status: 'completed',
        amount: 90000,
        paidAt: '2026-12-10T00:00:00.000Z',
        refundedAt: null,
        providerReference: null,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  },
}

const receivablesFixture: ReceivablesReportResponse = {
  meta: {
    currencyCode: 'USD',
    availableCurrencies: ['USD', 'RWF'],
    asOfDate: '2026-12-20',
    generatedAt: '2026-12-20T00:00:00.000Z',
  },
  summary: {
    totalOutstanding: 50000,
    notYetDueBalance: 20000,
    overdueBalance: 30000,
    outstandingInvoiceCount: 2,
    overdueInvoiceCount: 1,
  },
  breakdowns: {
    byStatus: [{ status: 'overdue', invoiceCount: 1, outstandingAmount: 50000 }],
    byCustomer: [],
  },
  items: {
    data: [
      {
        invoiceId: 'inv-1',
        invoiceNumber: 'INV-0001',
        customerId: 'c1',
        customerName: 'Kigali Traders',
        status: 'overdue',
        issuedAt: '2026-11-01T00:00:00.000Z',
        dueDate: '2026-11-15',
        daysOverdue: 35,
        agingBucket: 'days_31_60',
        totalAmount: 50000,
        creditedAmount: 0,
        paidAmount: 0,
        outstandingAmount: 50000,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  },
}

const agingFixture: ReceivablesAgingReportResponse = {
  meta: {
    currencyCode: 'USD',
    availableCurrencies: ['USD', 'RWF'],
    asOfDate: '2026-12-20',
    generatedAt: '2026-12-20T00:00:00.000Z',
  },
  summary: {
    totalOutstanding: 50000,
    overdueBalance: 30000,
    outstandingInvoiceCount: 2,
  },
  buckets: [
    {
      bucket: 'days_31_60',
      label: '31–60 days',
      invoiceCount: 1,
      outstandingAmount: 50000,
      sharePercent: 100,
    },
  ],
  byCustomer: [],
}

const customersFixture: CustomerPerformanceReportResponse = {
  meta: baseMeta('USD'),
  summary: {
    totalCustomers: 1,
    activeCustomersInPeriod: 1,
    totalInvoiced: 118000,
    totalCollected: 80000,
    totalOutstanding: 38000,
  },
  items: {
    data: [
      {
        customerId: 'c1',
        customerName: 'Kigali Traders',
        customerEmail: 'finance@kigali.test',
        totalInvoiced: 118000,
        totalCollected: 80000,
        outstandingBalance: 38000,
        overdueBalance: 10000,
        invoiceCount: 2,
        averageInvoiceValue: 59000,
        lastTransactionDate: '2026-12-10T00:00:00.000Z',
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  },
}

const taxFixture: TaxReportResponse = {
  meta: baseMeta('USD'),
  disclaimer: 'Summary of invoice-level taxes recorded in BizFlow. Not a statutory tax filing.',
  summary: {
    taxableAmount: 100000,
    taxAmount: 18000,
    grossAmount: 118000,
    invoiceCount: 2,
  },
  breakdowns: {
    byTaxCategory: [
      {
        taxRuleId: 'tr-1',
        taxRuleName: 'VAT 18%',
        taxRateBasisPoints: 1800,
        taxIsInclusive: false,
        taxableAmount: 100000,
        taxAmount: 18000,
        grossAmount: 118000,
        invoiceCount: 2,
      },
    ],
  },
  items: {
    data: [
      {
        invoiceId: 'inv-1',
        invoiceNumber: 'INV-0001',
        customerId: 'c1',
        customerName: 'Kigali Traders',
        status: 'sent',
        issuedAt: '2026-12-05T00:00:00.000Z',
        taxableAmount: 100000,
        taxAmount: 18000,
        grossAmount: 118000,
      },
    ],
    pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  },
}

describe('ReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
    vi.mocked(listMyOrganizations).mockResolvedValue([
      {
        id: ORG_ID,
        name: 'Acme Studio',
        countryCode: 'US',
        baseCurrency: 'USD',
        role: 'owner',
      },
    ])

    vi.mocked(exportReportCsv).mockResolvedValue(undefined)
    vi.mocked(getRevenueReport).mockResolvedValue(revenueFixture)
    vi.mocked(getCollectionsReport).mockResolvedValue(collectionsFixture)
    vi.mocked(getReceivablesReport).mockResolvedValue(receivablesFixture)
    vi.mocked(getReceivablesAgingReport).mockResolvedValue(agingFixture)
    vi.mocked(getCustomerPerformanceReport).mockResolvedValue(customersFixture)
    vi.mocked(getTaxReport).mockResolvedValue(taxFixture)
  })

  it('blocks members from /reports with a clear message and makes zero report API calls', async () => {
    vi.mocked(listMyOrganizations).mockResolvedValue([
      {
        id: ORG_ID,
        name: 'Acme Studio',
        countryCode: 'US',
        baseCurrency: 'USD',
        role: 'member',
      },
    ])

    renderReports('/reports')

    expect(await screen.findByText(/You do not have access to Reports/i)).toBeInTheDocument()
    expect(getRevenueReport).not.toHaveBeenCalled()
    expect(getCollectionsReport).not.toHaveBeenCalled()
    expect(getReceivablesReport).not.toHaveBeenCalled()
    expect(getReceivablesAgingReport).not.toHaveBeenCalled()
    expect(getCustomerPerformanceReport).not.toHaveBeenCalled()
    expect(getTaxReport).not.toHaveBeenCalled()
  })

  it('renders data for all 5 tabs including Top 20 labels, UTC notice, and Taxes disclaimer', async () => {
    renderReports('/reports')

    // Revenue tab (default)
    expect(await screen.findAllByText('1,180.00 USD')).not.toHaveLength(0)
    expect(screen.getByText(/Revenue by customer \(Top 20\)/i)).toBeInTheDocument()
    expect(screen.getAllByText(/All dates are in UTC/i).length).toBeGreaterThanOrEqual(1)

    // Collections tab
    await userEvent.click(screen.getByRole('tab', { name: 'Collections' }))
    expect(await screen.findAllByText('800.00 USD')).not.toHaveLength(0)
    expect(screen.getByText(/Collections by customer \(Top 20\)/i)).toBeInTheDocument()

    // Receivables tab
    await userEvent.click(screen.getByRole('tab', { name: 'Receivables' }))
    expect(await screen.findByText('31–60 days')).toBeInTheDocument()
    expect(screen.getAllByText('500.00 USD').length).toBeGreaterThanOrEqual(1)

    // Customers tab
    await userEvent.click(screen.getByRole('tab', { name: 'Customers' }))
    expect(await screen.findByText('Kigali Traders')).toBeInTheDocument()
    expect(screen.getAllByText('380.00 USD').length).toBeGreaterThanOrEqual(1)

    // Taxes tab
    await userEvent.click(screen.getByRole('tab', { name: 'Taxes' }))
    expect(await screen.findByText(/Not a statutory tax filing/i)).toBeInTheDocument()
    expect(screen.getByText(/VAT 18%/)).toBeInTheDocument()
  })

  it('renders empty states cleanly for all 5 tabs', async () => {
    vi.mocked(getRevenueReport).mockResolvedValue({
      ...revenueFixture,
      summary: {
        invoicedTotal: { current: 0, previous: 0, deltaAmount: 0, deltaPercent: null },
        invoicedSubtotal: 0,
        invoicedTax: 0,
        invoiceCount: 0,
        collectedInPeriod: 0,
        creditNotesMemo: 0,
      },
      series: { groupBy: 'month', points: [] },
      breakdowns: { byCustomer: [], byTaxCategory: [] },
      items: { data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
    })
    vi.mocked(getCollectionsReport).mockResolvedValue({
      ...collectionsFixture,
      summary: {
        netCollections: { current: 0, previous: 0, deltaAmount: 0, deltaPercent: null },
        grossPaymentsReceived: 0,
        refundTotals: 0,
        completedTransactionCount: 0,
        refundCount: 0,
      },
      series: { groupBy: 'month', points: [] },
      breakdowns: { byMethod: [], byCustomer: [] },
      items: { data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
    })
    vi.mocked(getReceivablesReport).mockResolvedValue({
      ...receivablesFixture,
      summary: {
        totalOutstanding: 0,
        notYetDueBalance: 0,
        overdueBalance: 0,
        outstandingInvoiceCount: 0,
        overdueInvoiceCount: 0,
      },
      breakdowns: { byStatus: [], byCustomer: [] },
      items: { data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
    })
    vi.mocked(getReceivablesAgingReport).mockResolvedValue({
      ...agingFixture,
      summary: { totalOutstanding: 0, overdueBalance: 0, outstandingInvoiceCount: 0 },
      buckets: [],
      byCustomer: [],
    })
    vi.mocked(getCustomerPerformanceReport).mockResolvedValue({
      ...customersFixture,
      summary: {
        totalCustomers: 0,
        activeCustomersInPeriod: 0,
        totalInvoiced: 0,
        totalCollected: 0,
        totalOutstanding: 0,
      },
      items: { data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
    })
    vi.mocked(getTaxReport).mockResolvedValue({
      ...taxFixture,
      summary: { taxableAmount: 0, taxAmount: 0, grossAmount: 0, invoiceCount: 0 },
      breakdowns: { byTaxCategory: [] },
      items: { data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
    })

    renderReports('/reports')
    expect(await screen.findByText(/No invoiced revenue in this period/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Collections' }))
    expect(await screen.findByText(/No collections recorded in this period/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Receivables' }))
    expect(await screen.findByText(/No open receivables as of/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Customers' }))
    expect(await screen.findByText(/No customers match the current filters/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Taxes' }))
    expect(await screen.findByText(/No taxed invoices in this period/i)).toBeInTheDocument()
  })

  it('shows API error message with Retry on each tab when requests fail', async () => {
    vi.mocked(getRevenueReport).mockRejectedValueOnce(
      new ApiError('Date range cannot exceed 366 days', 400),
    )
    vi.mocked(getCollectionsReport).mockRejectedValueOnce(new ApiError('Collections failed', 500))
    vi.mocked(getReceivablesReport).mockRejectedValueOnce(new ApiError('Receivables failed', 500))
    vi.mocked(getCustomerPerformanceReport).mockRejectedValueOnce(
      new ApiError('Customers failed', 500),
    )
    vi.mocked(getTaxReport).mockRejectedValueOnce(new ApiError('Taxes failed', 500))

    renderReports('/reports')
    expect(await screen.findByText(/Date range cannot exceed 366 days/i)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findAllByText('1,180.00 USD')).not.toHaveLength(0)

    await userEvent.click(screen.getByRole('tab', { name: 'Collections' }))
    expect(await screen.findByText(/Collections failed/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Receivables' }))
    expect(await screen.findByText(/Receivables failed/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Customers' }))
    expect(await screen.findByText(/Customers failed/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: 'Taxes' }))
    expect(await screen.findByText(/Taxes failed/i)).toBeInTheDocument()
  })

  it('sends matching currency and date queries and syncs them to URL, but keeps customer search out of URL', async () => {
    renderReports('/reports')
    await screen.findAllByText('1,180.00 USD')

    // Change currency
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'RWF')
    await waitFor(() => {
      expect(getRevenueReport).toHaveBeenCalledWith(
        expect.objectContaining({ currencyCode: 'RWF' }),
      )
    })
    expect(screen.getByTestId('location-search').textContent).toContain('currency=RWF')

    // Change date preset
    await userEvent.selectOptions(screen.getByLabelText('Date preset'), 'last_month')
    await waitFor(() => {
      expect(getRevenueReport).toHaveBeenCalledWith(
        expect.objectContaining({ preset: 'last_month', currencyCode: 'RWF' }),
      )
    })
    expect(screen.getByTestId('location-search').textContent).toContain('preset=last_month')

    // Switch to Customers tab and type a search term -> debounced, sent to API, NOT in URL
    await userEvent.click(screen.getByRole('tab', { name: 'Customers' }))
    await screen.findByText('Kigali Traders')
    const searchInput = screen.getByLabelText('Search customers')
    await userEvent.type(searchInput, 'Kigali')

    await waitFor(
      () => {
        expect(getCustomerPerformanceReport).toHaveBeenCalledWith(
          expect.objectContaining({ search: 'Kigali' }),
        )
      },
      { timeout: 1500 },
    )
    expect(screen.getByTestId('location-search').textContent).not.toContain('Kigali')
    expect(screen.getByTestId('location-search').textContent).not.toContain('search=')
  })

  it('R1: shows an error banner with Retry when GET /organizations fails instead of "no access"', async () => {
    vi.mocked(listMyOrganizations).mockRejectedValueOnce(new ApiError('Org lookup failed', 500))

    renderReports('/reports')

    expect(await screen.findByText(/Could not verify workspace permissions/i)).toBeInTheDocument()
    expect(screen.getByText(/Org lookup failed/i)).toBeInTheDocument()
    expect(screen.queryByText(/You do not have access to Reports/i)).not.toBeInTheDocument()
    expect(getRevenueReport).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findAllByText('1,180.00 USD')).not.toHaveLength(0)
  })

  it('R2: keeps ?currency=USD on initial load and error, and resets currency/page/search when switching business', async () => {
    vi.mocked(listMyOrganizations).mockResolvedValue([
      { id: 'org-1', name: 'Org One', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
      { id: 'org-2', name: 'Org Two', countryCode: 'RW', baseCurrency: 'RWF', role: 'owner' },
    ])
    vi.mocked(getRevenueReport).mockRejectedValueOnce(new ApiError('Temporary failure', 500))

    renderReports('/reports?currency=USD')

    // Currency box keeps showing USD even after an error (not "Base currency")
    expect(await screen.findByText(/Temporary failure/i)).toBeInTheDocument()
    expect((screen.getByLabelText('Currency') as HTMLSelectElement).value).toBe('USD')
    expect(getRevenueReport).toHaveBeenCalledWith(expect.objectContaining({ currencyCode: 'USD' }))

    // Retry succeeds with USD
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findAllByText('1,180.00 USD')).not.toHaveLength(0)

    // Switch to Customers tab and enter a search term, then switch business
    await userEvent.click(screen.getByRole('tab', { name: 'Customers' }))
    await screen.findByText('Kigali Traders')
    await userEvent.type(screen.getByLabelText('Search customers'), 'Kigali')

    vi.mocked(getCustomerPerformanceReport).mockClear()
    await act(async () => {
      useOrganizationStore.setState({ currentOrganizationId: 'org-2' })
    })

    // Currency dropped from URL, search cleared, and org-2 queried with currencyCode: undefined & page: 1
    await waitFor(() => {
      expect(screen.getByTestId('location-search').textContent).not.toContain('currency=')
      expect(getCustomerPerformanceReport).toHaveBeenCalledWith(
        expect.objectContaining({ currencyCode: undefined, search: undefined, page: 1 }),
      )
    })
    expect((screen.getByLabelText('Search customers') as HTMLInputElement).value).toBe('')
  })

  it('R3: displays "—" for negative or zero daysOverdue and positive integers for overdue invoices', async () => {
    vi.mocked(getReceivablesReport).mockResolvedValueOnce({
      ...receivablesFixture,
      items: {
        data: [
          {
            ...receivablesFixture.items.data[0],
            invoiceId: 'inv-future',
            invoiceNumber: 'INV-0002',
            daysOverdue: -17,
            agingBucket: 'not_yet_due',
          },
          {
            ...receivablesFixture.items.data[0],
            invoiceId: 'inv-late',
            invoiceNumber: 'INV-0001',
            daysOverdue: 35,
            agingBucket: 'days_31_60',
          },
        ],
        pagination: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
      },
    })

    renderReports('/reports?tab=receivables')

    expect(await screen.findByText('INV-0002')).toBeInTheDocument()
    expect(screen.queryByText('-17')).not.toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText('35')).toBeInTheDocument()
  })

  it('R4 & R7: shows UTC dates in Revenue, Collections (paid & refunded), and Taxes tables and formats method/status labels', async () => {
    vi.mocked(getCollectionsReport).mockResolvedValueOnce({
      ...collectionsFixture,
      items: {
        data: [
          {
            ...collectionsFixture.items.data[0],
            paymentId: 'p-paid',
            method: 'bank_transfer',
            status: 'completed',
            paidAt: '2026-12-10T09:00:00.000Z',
            refundedAt: null,
          },
          {
            ...collectionsFixture.items.data[0],
            paymentId: 'p-refund',
            invoiceNumber: 'INV-0002',
            method: 'cash',
            status: 'refunded',
            paidAt: '2026-12-08T09:00:00.000Z',
            refundedAt: '2026-12-12T15:00:00.000Z',
          },
        ],
        pagination: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
      },
    })

    renderReports('/reports')
    // Revenue -> Invoices has Issued (UTC)
    expect(await screen.findByText('Issued (UTC)')).toBeInTheDocument()
    expect(screen.getByText('2026-12-05')).toBeInTheDocument()

    // Collections -> Transactions has Paid (UTC), Refunded (UTC), and readable labels
    await userEvent.click(screen.getByRole('tab', { name: 'Collections' }))
    expect(await screen.findByText('Paid (UTC)')).toBeInTheDocument()
    expect(screen.getByText('Refunded (UTC)')).toBeInTheDocument()
    expect(screen.getByText('2026-12-10')).toBeInTheDocument()
    expect(screen.getByText('2026-12-12')).toBeInTheDocument()
    expect(screen.getByText('Bank transfer')).toBeInTheDocument()
    expect(screen.getByText('Cash')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getAllByText('Refunded').length).toBeGreaterThanOrEqual(1)

    // Taxes -> By invoice has Issued (UTC)
    await userEvent.click(screen.getByRole('tab', { name: 'Taxes' }))
    expect(await screen.findByText('Issued (UTC)')).toBeInTheDocument()
    expect(screen.getByText('2026-12-05')).toBeInTheDocument()
  })

  it('R5: choosing Custom range without dates sends no request and shows neutral prompt; reversed range shows API error', async () => {
    renderReports('/reports')
    await screen.findAllByText('1,180.00 USD')
    vi.mocked(getRevenueReport).mockClear()

    await userEvent.selectOptions(screen.getByLabelText('Date preset'), 'custom')
    expect(
      await screen.findByText(/Select both a From date and a To date \(UTC\)/i),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Could not load revenue report/i)).not.toBeInTheDocument()
    expect(getRevenueReport).not.toHaveBeenCalled()

    // Enter a reversed date range -> sends request and shows API's error message
    vi.mocked(getRevenueReport).mockRejectedValueOnce(
      new ApiError('from date must be on or before to date', 400),
    )
    await userEvent.type(screen.getByLabelText('From date'), '2026-12-31')
    expect(getRevenueReport).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('To date'), '2026-12-01')

    expect(
      await screen.findByText(/from date must be on or before to date/i),
    ).toBeInTheDocument()
  })

  it('R6: debounces customer search by ~300ms and keeps previous table visible while updating', async () => {
    let resolveSearch: ((val: CustomerPerformanceReportResponse) => void) | null = null
    vi.mocked(getCustomerPerformanceReport)
      .mockResolvedValueOnce(customersFixture)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSearch = resolve
          }),
      )

    renderReports('/reports?tab=customers')
    expect(await screen.findByText('Kigali Traders')).toBeInTheDocument()
    expect(getCustomerPerformanceReport).toHaveBeenCalledTimes(1)

    await userEvent.type(screen.getByLabelText('Search customers'), 'Kig')

    // Should NOT fire one request per keystroke — wait for the single debounced call
    await waitFor(
      () => {
        expect(getCustomerPerformanceReport).toHaveBeenCalledTimes(2)
      },
      { timeout: 1500 },
    )
    expect(getCustomerPerformanceReport).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'Kig' }),
    )

    // Previous table stays visible with updating notice while pending
    expect(screen.getByRole('status')).toHaveTextContent(/Updating report/i)
    expect(screen.getByText('Kigali Traders')).toBeInTheDocument()

    await act(async () => {
      resolveSearch?.(customersFixture)
    })
    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
  })

  it('B2: Export CSV sends active filters (including customer search), disables during custom range or while running, and displays errors', async () => {
    renderReports('/reports?tab=customers&currency=RWF&preset=last_month')
    expect(await screen.findByText('Kigali Traders')).toBeInTheDocument()

    // Type search text and click Export CSV
    await userEvent.type(screen.getByLabelText('Search customers'), 'Kigali')
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }))

    expect(exportReportCsv).toHaveBeenCalledWith(
      'customers',
      expect.objectContaining({
        preset: 'last_month',
        currencyCode: 'RWF',
        search: 'Kigali',
        sortBy: 'totalInvoiced',
        sortDir: 'desc',
      }),
    )

    // Custom range incomplete -> Export CSV button is disabled
    await userEvent.selectOptions(screen.getByLabelText('Date preset'), 'custom')
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled()

    // Receivables tab has two export buttons: invoices and aging
    await userEvent.click(screen.getByRole('tab', { name: 'Receivables' }))
    expect(await screen.findByText('31–60 days')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Export invoices CSV' }))
    expect(exportReportCsv).toHaveBeenCalledWith(
      'receivables',
      expect.objectContaining({ currencyCode: 'RWF' }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Export aging CSV' }))
    expect(exportReportCsv).toHaveBeenCalledWith(
      'receivables_aging',
      expect.objectContaining({ currencyCode: 'RWF' }),
    )

    // Export failure displays error message
    vi.mocked(exportReportCsv).mockRejectedValueOnce(new ApiError('Export failed on server', 500))
    await userEvent.click(screen.getByRole('button', { name: 'Export invoices CSV' }))
    expect(await screen.findByText(/Export failed on server/i)).toBeInTheDocument()
  })
})
