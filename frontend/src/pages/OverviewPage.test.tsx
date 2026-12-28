import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../stores/organization-store.ts'
import { renderWithProviders } from '../test-utils.tsx'
import { OverviewPage } from './OverviewPage.tsx'

vi.mock('../features/organizations/api.ts', () => ({ getCurrentOrganization: vi.fn() }))
vi.mock('../features/invoicing/api.ts', () => ({ listInvoices: vi.fn() }))
vi.mock('../features/quotations/api.ts', () => ({ listQuotations: vi.fn() }))
vi.mock('../features/crm/api.ts', () => ({ listLeads: vi.fn(), listCustomers: vi.fn() }))
vi.mock('../features/payments/api.ts', () => ({ listPayments: vi.fn() }))

import { listCustomers, listLeads } from '../features/crm/api.ts'
import { listInvoices } from '../features/invoicing/api.ts'
import { getCurrentOrganization } from '../features/organizations/api.ts'
import { listPayments } from '../features/payments/api.ts'
import { listQuotations } from '../features/quotations/api.ts'

const ORG_ID = 'org-1'

describe('OverviewPage', () => {
  beforeEach(() => {
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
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

  it('displays live billed, collected, and outstanding totals from invoices and payments', async () => {
    renderWithProviders(<OverviewPage />)

    expect(await screen.findByText('1000.00')).toBeInTheDocument()
    expect(screen.getByText('400.00')).toBeInTheDocument()
    expect(screen.getByText('600.00')).toBeInTheDocument()
    expect(screen.getByText('INV-0001')).toBeInTheDocument()
  })
})
