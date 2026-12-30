import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { PaymentsPage } from './PaymentsPage.tsx'

vi.mock('../../features/payments/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../../features/payments/api.ts')>(
    '../../features/payments/api.ts',
  )
  return { ...actual, listPayments: vi.fn(), refundPayment: vi.fn() }
})
vi.mock('../../features/invoicing/api.ts', () => ({ listInvoices: vi.fn() }))
vi.mock('../../features/crm/api.ts', () => ({ listCustomers: vi.fn() }))
vi.mock('../../features/organizations/api.ts', () => ({
  getCurrentOrganization: vi.fn().mockResolvedValue({ id: 'org-1', status: 'active' }),
  listMyOrganizations: vi.fn(),
}))

import { listCustomers } from '../../features/crm/api.ts'
import { listInvoices } from '../../features/invoicing/api.ts'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { listPayments } from '../../features/payments/api.ts'

const ORG_ID = 'org-1'

const samplePayment = {
  id: 'pay-1',
  organizationId: ORG_ID,
  invoiceId: 'inv-1',
  customerId: 'cust-1',
  amount: 50000,
  currencyCode: 'USD',
  method: 'bank_transfer' as const,
  status: 'completed' as const,
  provider: 'manual',
  providerReference: 'WIRE-100',
  paidAt: '2026-12-20T00:00:00.000Z',
  notes: null,
  refundedAt: null,
  refundReason: null,
  createdAt: '2026-12-20T00:00:00.000Z',
}

describe('PaymentsPage', () => {
  beforeEach(() => {
    vi.mocked(listPayments).mockReset()
    vi.mocked(listInvoices).mockResolvedValue([
      {
        id: 'inv-1',
        number: 1,
        numberPrefix: 'INV-',
        customerId: 'cust-1',
        quotationId: null,
        status: 'paid',
        currencyCode: 'USD',
        subtotalAmount: 50000,
        taxTotalAmount: 0,
        totalAmount: 50000,
        creditedAmount: 0,
        paidAmount: 50000,
        balanceDue: 0,
        dueDate: '2027-01-15',
        notes: null,
        pdfStorageKey: null,
        sentAt: null,
        createdAt: '2026-12-15T00:00:00.000Z',
      },
    ])
    vi.mocked(listCustomers).mockResolvedValue([
      {
        id: 'cust-1',
        name: 'Acme Co',
        email: 'billing@acme.test',
        phone: null,
        convertedFromLeadId: null,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ])
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
  })

  it('lists payments and shows Refund action for owner', async () => {
    vi.mocked(listMyOrganizations).mockResolvedValue([
      { id: ORG_ID, name: 'Demo', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
    ])
    vi.mocked(listPayments).mockResolvedValue([samplePayment])

    renderWithProviders(<PaymentsPage />)

    expect(await screen.findByText('INV-0001')).toBeInTheDocument()
    expect(screen.getByText('Acme Co')).toBeInTheDocument()
    expect(screen.getAllByText('500.00 USD').length).toBeGreaterThanOrEqual(1)
    expect(await screen.findByRole('button', { name: 'Refund' })).toBeInTheDocument()
  })

  it('hides Refund action from a member', async () => {
    vi.mocked(listMyOrganizations).mockResolvedValue([
      { id: ORG_ID, name: 'Demo', countryCode: 'US', baseCurrency: 'USD', role: 'member' },
    ])
    vi.mocked(listPayments).mockResolvedValue([samplePayment])

    renderWithProviders(<PaymentsPage />)

    expect(await screen.findByText('INV-0001')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Refund' })).not.toBeInTheDocument()
  })

  it('R3: renders payment date in the business time zone rather than slicing UTC', async () => {
    const { getCurrentOrganization } = await import('../../features/organizations/api.ts')
    vi.mocked(getCurrentOrganization).mockResolvedValueOnce({
      id: ORG_ID,
      name: 'Tokyo Co',
      countryCode: 'JP',
      baseCurrency: 'JPY',
      timezone: 'Asia/Tokyo',
      industry: null,
      status: 'active',
      settings: {
        id: 's-1',
        organizationId: ORG_ID,
        dateFormat: 'YYYY-MM-DD',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 1,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })
    vi.mocked(listMyOrganizations).mockResolvedValue([
      { id: ORG_ID, name: 'Tokyo Co', countryCode: 'JP', baseCurrency: 'JPY', role: 'owner' },
    ])
    // 2026-12-20 22:30 UTC is 2026-12-21 07:30 in Asia/Tokyo
    vi.mocked(listPayments).mockResolvedValue([
      { ...samplePayment, paidAt: '2026-12-20T22:30:00.000Z' },
    ])

    renderWithProviders(<PaymentsPage />)

    expect(await screen.findByText('2026-12-21')).toBeInTheDocument()
  })
})
