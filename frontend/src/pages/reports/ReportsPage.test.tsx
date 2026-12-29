import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { ReportsPage } from './ReportsPage.tsx'

vi.mock('../../features/organizations/api.ts', () => ({
  listMyOrganizations: vi.fn(),
}))

vi.mock('../../features/reports/api.ts', () => ({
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

    // Switch to Customers tab and type a search term -> sent to API, NOT in URL
    await userEvent.click(screen.getByRole('tab', { name: 'Customers' }))
    await screen.findByText('Kigali Traders')
    const searchInput = screen.getByLabelText('Search customers')
    await userEvent.type(searchInput, 'Kigali')

    await waitFor(() => {
      expect(getCustomerPerformanceReport).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'Kigali' }),
      )
    })
    expect(screen.getByTestId('location-search').textContent).not.toContain('Kigali')
    expect(screen.getByTestId('location-search').textContent).not.toContain('search=')
  })
})
