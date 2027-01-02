import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../lib/api.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'
import { renderWithProviders } from '../test-utils.tsx'
import { OverviewPage } from './OverviewPage.tsx'

vi.mock('../features/organizations/api.ts', () => ({
  getCurrentOrganization: vi.fn(),
  listMyOrganizations: vi.fn(),
}))
vi.mock('../features/invoicing/api.ts', () => ({ listInvoices: vi.fn() }))
vi.mock('../features/quotations/api.ts', () => ({
  listQuotations: vi.fn(),
  listUnseenQuotationAnswers: vi.fn(),
  markQuotationResponseSeen: vi.fn(),
  markAllQuotationResponsesSeen: vi.fn(),
}))
vi.mock('../features/crm/api.ts', () => ({ listLeads: vi.fn(), listCustomers: vi.fn() }))
vi.mock('../features/payments/api.ts', () => ({ listPayments: vi.fn() }))
vi.mock('../features/reports/api.ts', () => ({ getOverviewReport: vi.fn() }))
vi.mock('../features/reports/ReportCharts.tsx', () => ({
  RevenueCollectionsChart: () => <div data-testid="revenue-collections-chart" />,
}))

import { listCustomers, listLeads } from '../features/crm/api.ts'
import { listInvoices } from '../features/invoicing/api.ts'
import { getCurrentOrganization, listMyOrganizations } from '../features/organizations/api.ts'
import { listPayments } from '../features/payments/api.ts'
import { listQuotations, listUnseenQuotationAnswers } from '../features/quotations/api.ts'
import { getOverviewReport } from '../features/reports/api.ts'

const ORG_ID = 'org-1'

describe('OverviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
    vi.mocked(listMyOrganizations).mockResolvedValue([
      {
        id: ORG_ID,
        name: 'Demo Company',
        countryCode: 'US',
        baseCurrency: 'USD',
        role: 'member',
      },
    ])
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: ORG_ID,
      name: 'Demo Company',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      settings: {
        id: 'set-1',
        organizationId: ORG_ID,
        dateFormat: 'DD/MM/YYYY',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 2,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })
    vi.mocked(listCustomers).mockResolvedValue([
      {
        id: 'cust-1',
        name: 'Northwind Studio',
        email: 'billing@northwind.test',
        phone: null,
        convertedFromLeadId: null,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ])
    vi.mocked(listLeads).mockResolvedValue([])
    vi.mocked(listQuotations).mockResolvedValue([])
    vi.mocked(listUnseenQuotationAnswers).mockResolvedValue({
      totalCount: 0,
      canMarkSeen: true,
      items: [],
    })
    vi.mocked(listInvoices).mockResolvedValue([
      {
        id: 'inv-1',
        number: 1,
        numberPrefix: 'INV-',
        customerId: 'cust-1',
        quotationId: null,
        status: 'partially_paid',
        currencyCode: 'USD',
        subtotalAmount: 100000,
        taxTotalAmount: 0,
        totalAmount: 100000,
        creditedAmount: 0,
        paidAmount: 40000,
        balanceDue: 60000,
        dueDate: '2027-01-15',
        notes: null,
        pdfStorageKey: null,
        sentAt: null,
        createdAt: '2026-12-15T00:00:00.000Z',
      },
    ])
    vi.mocked(listPayments).mockResolvedValue([
      {
        id: 'pay-1',
        organizationId: ORG_ID,
        invoiceId: 'inv-1',
        customerId: 'cust-1',
        amount: 40000,
        currencyCode: 'USD',
        method: 'bank_transfer',
        status: 'completed',
        provider: 'manual',
        providerReference: null,
        paidAt: '2026-12-16T00:00:00.000Z',
        notes: null,
        refundedAt: null,
        refundReason: null,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
    ])
  })

  it('displays live billed, collected, and outstanding totals for a member without calling reports API', async () => {
    renderWithProviders(<OverviewPage />)

    expect(await screen.findAllByText('1,000.00 USD')).not.toHaveLength(0)
    expect(screen.getByText('400.00 USD')).toBeInTheDocument()
    expect(screen.getByText('600.00 USD')).toBeInTheDocument()
    expect(screen.getByText('INV-0001')).toBeInTheDocument()
    expect(screen.getByText(/Money totals count base currency only \(USD\)/i)).toBeInTheDocument()
    expect(getOverviewReport).not.toHaveBeenCalled()
  })

  it('excludes draft and void invoices from billed and outstanding and computes outstanding per issued invoice', async () => {
    const baseInvoice = {
      numberPrefix: 'INV-',
      customerId: 'cust-1',
      quotationId: null,
      currencyCode: 'USD',
      taxTotalAmount: 0,
      dueDate: '2027-01-15',
      notes: null,
      pdfStorageKey: null,
      sentAt: null,
      createdAt: '2026-12-15T00:00:00.000Z',
    }
    vi.mocked(listInvoices).mockResolvedValue([
      {
        ...baseInvoice,
        id: 'inv-draft',
        number: 1,
        status: 'draft',
        subtotalAmount: 500000,
        totalAmount: 500000,
        creditedAmount: 0,
        paidAmount: 0,
        balanceDue: 500000,
      },
      {
        ...baseInvoice,
        id: 'inv-sent',
        number: 2,
        status: 'sent',
        subtotalAmount: 30000,
        totalAmount: 30000,
        creditedAmount: 0,
        paidAmount: 10000,
        balanceDue: 20000,
      },
      {
        ...baseInvoice,
        id: 'inv-paid',
        number: 3,
        status: 'paid',
        subtotalAmount: 20000,
        totalAmount: 20000,
        creditedAmount: 0,
        paidAmount: 20000,
        balanceDue: 0,
      },
      {
        ...baseInvoice,
        id: 'inv-void',
        number: 4,
        status: 'void',
        subtotalAmount: 90000,
        totalAmount: 90000,
        creditedAmount: 0,
        paidAmount: 0,
        balanceDue: 90000,
      },
    ])
    vi.mocked(listPayments).mockResolvedValue([
      {
        id: 'pay-sent-partial',
        organizationId: ORG_ID,
        invoiceId: 'inv-sent',
        customerId: 'cust-1',
        amount: 10000,
        currencyCode: 'USD',
        method: 'bank_transfer',
        status: 'completed',
        provider: 'manual',
        providerReference: null,
        paidAt: '2026-12-16T00:00:00.000Z',
        notes: null,
        refundedAt: null,
        refundReason: null,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
      {
        id: 'pay-paid-full',
        organizationId: ORG_ID,
        invoiceId: 'inv-paid',
        customerId: 'cust-1',
        amount: 20000,
        currencyCode: 'USD',
        method: 'bank_transfer',
        status: 'completed',
        provider: 'manual',
        providerReference: null,
        paidAt: '2026-12-16T00:00:00.000Z',
        notes: null,
        refundedAt: null,
        refundReason: null,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
    ])

    renderWithProviders(<OverviewPage />)

    expect(await screen.findByText('500.00 USD')).toBeInTheDocument()
    expect(screen.getAllByText('300.00 USD').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('200.00 USD').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/2 issued invoices/)).toBeInTheDocument()
    expect(screen.getAllByText(/% of non-void/).length).toBeGreaterThanOrEqual(4)
  })

  it('totals only the base currency when invoices and payments exist in mixed currencies', async () => {
    vi.mocked(listInvoices).mockResolvedValue([
      {
        id: 'inv-usd',
        number: 1,
        numberPrefix: 'INV-',
        customerId: 'cust-1',
        quotationId: null,
        status: 'sent',
        currencyCode: 'USD',
        subtotalAmount: 10000,
        taxTotalAmount: 0,
        totalAmount: 10000, // 100.00 USD
        creditedAmount: 0,
        paidAmount: 0,
        balanceDue: 10000,
        dueDate: '2027-01-15',
        notes: null,
        pdfStorageKey: null,
        sentAt: null,
        createdAt: '2026-12-15T00:00:00.000Z',
      },
      {
        id: 'inv-rwf',
        number: 2,
        numberPrefix: 'INV-',
        customerId: 'cust-1',
        quotationId: null,
        status: 'sent',
        currencyCode: 'RWF',
        subtotalAmount: 5000000,
        taxTotalAmount: 0,
        totalAmount: 5000000, // 50,000 RWF — must NOT be added to USD totals
        creditedAmount: 0,
        paidAmount: 0,
        balanceDue: 5000000,
        dueDate: '2027-01-15',
        notes: null,
        pdfStorageKey: null,
        sentAt: null,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
    ])
    vi.mocked(listPayments).mockResolvedValue([
      {
        id: 'pay-usd',
        organizationId: ORG_ID,
        invoiceId: 'inv-usd',
        customerId: 'cust-1',
        amount: 2500, // 25.00 USD
        currencyCode: 'USD',
        method: 'bank_transfer',
        status: 'completed',
        provider: 'manual',
        providerReference: null,
        paidAt: '2026-12-16T00:00:00.000Z',
        notes: null,
        refundedAt: null,
        refundReason: null,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
      {
        id: 'pay-rwf',
        organizationId: ORG_ID,
        invoiceId: 'inv-rwf',
        customerId: 'cust-1',
        amount: 2000000, // 20,000 RWF — must NOT be added to USD totals
        currencyCode: 'RWF',
        method: 'cash',
        status: 'completed',
        provider: 'manual',
        providerReference: null,
        paidAt: '2026-12-16T00:00:00.000Z',
        notes: null,
        refundedAt: null,
        refundReason: null,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
    ])

    renderWithProviders(<OverviewPage />)

    // Total Billed & Outstanding must be 100.00 USD (NOT 50,100.00 USD)
    expect(await screen.findAllByText('100.00 USD')).not.toHaveLength(0)
    // Payments Collected must be 25.00 USD (NOT 20,025.00 USD)
    expect(screen.getByText('25.00 USD')).toBeInTheDocument()
    expect(screen.queryByText(/50,100/)).not.toBeInTheDocument()
    expect(screen.queryByText(/20,025/)).not.toBeInTheDocument()
    // Individual recent invoice row still shows its own RWF currency
    expect(screen.getByText('50,000 RWF')).toBeInTheDocument()
    expect(getOverviewReport).not.toHaveBeenCalled()
  })

  it('uses GET /reports/overview for owners and supports switching currency', async () => {
    vi.mocked(listMyOrganizations).mockResolvedValue([
      {
        id: ORG_ID,
        name: 'Demo Company',
        countryCode: 'US',
        baseCurrency: 'USD',
        role: 'owner',
      },
    ])
    vi.mocked(getOverviewReport).mockImplementation(async (params) => {
      const code = params?.currencyCode ?? 'USD'
      return {
        meta: {
          currencyCode: code,
          availableCurrencies: ['USD', 'RWF'],
          period: { preset: 'this_month', from: '2026-12-01', to: '2026-12-31', timezone: 'UTC' },
          comparisonPeriod: { from: '2026-11-01', to: '2026-11-30' },
          generatedAt: '2026-12-20T00:00:00.000Z',
        },
        summary: {
          totalInvoiced: {
            current: code === 'RWF' ? 5000000 : 120000,
            previous: 100000,
            deltaAmount: 20000,
            deltaPercent: 20,
          },
          totalCollected: {
            current: code === 'RWF' ? 2000000 : 80000,
            previous: 50000,
            deltaAmount: 30000,
            deltaPercent: 60,
          },
          outstandingReceivables: code === 'RWF' ? 3000000 : 40000,
          overdueReceivables: 10000,
          creditNotesIssuedMemo: 0,
          invoicesIssuedCount: 3,
          paidInvoicesCount: 1,
          outstandingInvoicesCount: 2,
          overdueInvoicesCount: 1,
          customerCount: 1,
          collectionRate: {
            label: 'Cash collected in period / Invoiced in period',
            numerator: 80000,
            denominator: 120000,
            ratePercent: 66.7,
          },
        },
        series: {
          groupBy: 'month',
          revenue: [{ bucket: '2026-12', amount: code === 'RWF' ? 5000000 : 120000, count: 3 }],
          collections: [{ bucket: '2026-12', amount: code === 'RWF' ? 2000000 : 80000, count: 2 }],
        },
        topCustomers: [
          {
            customerId: 'cust-1',
            customerName: 'Northwind Studio',
            totalInvoiced: code === 'RWF' ? 5000000 : 120000,
            totalCollected: code === 'RWF' ? 2000000 : 80000,
            outstandingBalance: code === 'RWF' ? 3000000 : 40000,
            invoiceCount: 3,
          },
        ],
        recentActivity: [
          {
            id: 'inv-1',
            type: 'invoice',
            reference: 'INV-0001',
            customerId: 'cust-1',
            customerName: 'Northwind Studio',
            amount: code === 'RWF' ? 5000000 : 120000,
            status: 'sent',
            occurredAt: '2026-12-15T10:00:00.000Z',
          },
        ],
      }
    })

    renderWithProviders(<OverviewPage />)

    expect(await screen.findAllByText('1,200.00 USD')).not.toHaveLength(0)
    expect(screen.getByText(/Top 5 customers \(USD\)/i)).toBeInTheDocument()
    expect(screen.getByText(/INV-0001 · Northwind Studio/)).toBeInTheDocument()
    expect(getOverviewReport).toHaveBeenCalledWith({
      preset: 'this_month',
      currencyCode: undefined,
    })

    const select = screen.getByLabelText('Dashboard currency')
    await userEvent.selectOptions(select, 'RWF')

    expect(await screen.findAllByText('50,000 RWF')).not.toHaveLength(0)
    expect(getOverviewReport).toHaveBeenCalledWith({
      preset: 'this_month',
      currencyCode: 'RWF',
    })
  })

  it('shows an error banner with Retry and does not show zeros or empty-list text when a request fails (T3)', async () => {
    vi.mocked(listInvoices).mockRejectedValueOnce(new ApiError('Backend unavailable', 503))

    renderWithProviders(<OverviewPage />)

    expect(await screen.findByText(/Could not load dashboard data/)).toBeInTheDocument()
    expect(screen.getByText(/Backend unavailable/)).toBeInTheDocument()
    expect(screen.queryByText('0.00 USD')).not.toBeInTheDocument()
    expect(screen.queryByText('No invoices issued yet.')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findAllByText('1,000.00 USD')).not.toHaveLength(0)
  })

  it('R1: shows an error banner with Retry when GET /organizations fails instead of falling back to member dashboard', async () => {
    vi.mocked(listMyOrganizations).mockRejectedValueOnce(new ApiError('Org service down', 500))

    renderWithProviders(<OverviewPage />)

    expect(await screen.findByText(/Could not load workspace permissions/i)).toBeInTheDocument()
    expect(screen.getByText(/Org service down/i)).toBeInTheDocument()
    expect(listInvoices).not.toHaveBeenCalled()
    expect(getOverviewReport).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findAllByText('1,000.00 USD')).not.toHaveLength(0)
  })

  it('R2, R6, R7, R8: keeps previous figures marked as updating on currency change, hides zero Top 5 rows, formats activity status, and resets currency on business switch', async () => {
    vi.mocked(listMyOrganizations).mockResolvedValue([
      { id: 'org-1', name: 'Org One', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
      { id: 'org-2', name: 'Org Two', countryCode: 'RW', baseCurrency: 'RWF', role: 'owner' },
    ])

    let resolveSecondCall: ((val: Awaited<ReturnType<typeof getOverviewReport>>) => void) | null =
      null

    const makeOverview = (code: string, invoiced: number) => ({
      meta: {
        currencyCode: code,
        availableCurrencies: code === 'USD' ? ['USD', 'RWF'] : ['RWF'],
        period: { preset: 'this_month' as const, from: '2026-12-01', to: '2026-12-31', timezone: 'UTC' as const },
        comparisonPeriod: { from: '2026-11-01', to: '2026-11-30' },
        generatedAt: '2026-12-20T00:00:00.000Z',
      },
      summary: {
        totalInvoiced: { current: invoiced, previous: 0, deltaAmount: invoiced, deltaPercent: null },
        totalCollected: { current: 0, previous: 0, deltaAmount: 0, deltaPercent: null },
        outstandingReceivables: invoiced,
        overdueReceivables: 0,
        creditNotesIssuedMemo: 0,
        invoicesIssuedCount: 1,
        paidInvoicesCount: 0,
        outstandingInvoicesCount: 1,
        overdueInvoicesCount: 0,
        customerCount: 2,
        collectionRate: { label: 'Rate', numerator: 0, denominator: invoiced, ratePercent: 0 },
      },
      series: {
        groupBy: 'month' as const,
        revenue: [{ bucket: '2026-12', amount: invoiced, count: 1 }],
        collections: [],
      },
      topCustomers: [
        {
          customerId: 'cust-active',
          customerName: 'Active Co',
          totalInvoiced: invoiced,
          totalCollected: 0,
          outstandingBalance: invoiced,
          invoiceCount: 1,
        },
        {
          customerId: 'cust-zero',
          customerName: 'Zero Currency Customer',
          totalInvoiced: 0,
          totalCollected: 0,
          outstandingBalance: 0,
          invoiceCount: 0,
        },
      ],
      recentActivity: [
        {
          id: 'inv-1',
          type: 'invoice' as const,
          reference: 'INV-0001',
          customerId: 'cust-active',
          customerName: 'Active Co',
          amount: invoiced,
          status: 'partially_paid',
          occurredAt: '2026-12-15T10:00:00.000Z',
        },
      ],
    })

    vi.mocked(getOverviewReport)
      .mockResolvedValueOnce(makeOverview('USD', 120000))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecondCall = resolve
          }),
      )
      .mockResolvedValueOnce(makeOverview('RWF', 5000000))

    renderWithProviders(<OverviewPage />)

    // R8: active customer shown, all-zero customer hidden; R7: "Partially paid" formatted
    expect(await screen.findAllByText('1,200.00 USD')).not.toHaveLength(0)
    expect(screen.getAllByText('Active Co').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Zero Currency Customer')).not.toBeInTheDocument()
    expect(screen.getByText('Partially paid')).toBeInTheDocument()
    expect(screen.queryByText('partially_paid')).not.toBeInTheDocument()

    // R6: changing currency keeps previous USD figures visibly marked as updating (no full blank)
    await userEvent.selectOptions(screen.getByLabelText('Dashboard currency'), 'RWF')
    expect(await screen.findByRole('status')).toHaveTextContent(/Updating figures for RWF/i)
    expect(screen.queryByText('Loading dashboard...')).not.toBeInTheDocument()
    // Old figures stay labeled USD until RWF resolves
    expect(screen.getAllByText('1,200.00 USD').length).toBeGreaterThanOrEqual(1)

    await act(async () => {
      resolveSecondCall?.(makeOverview('RWF', 5000000))
    })
    expect(await screen.findAllByText('50,000 RWF')).not.toHaveLength(0)

    // R2: switching business drops the chosen currency and requests new org with currencyCode: undefined
    await act(async () => {
      useOrganizationStore.setState({ currentOrganizationId: 'org-2' })
    })
    await waitFor(() => {
      expect(getOverviewReport).toHaveBeenLastCalledWith({
        preset: 'this_month',
        currencyCode: undefined,
      })
    })
  })
})
