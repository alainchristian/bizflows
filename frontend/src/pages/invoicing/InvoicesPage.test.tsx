import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { InvoicesPage } from './InvoicesPage.tsx'

vi.mock('../../features/invoicing/api.ts', () => ({
  listInvoices: vi.fn(),
}))
vi.mock('../../features/crm/api.ts', () => ({
  listCustomers: vi.fn(),
}))

import { listCustomers } from '../../features/crm/api.ts'
import { listInvoices } from '../../features/invoicing/api.ts'

const ORG_ID = 'org-1'

describe('InvoicesPage', () => {
  beforeEach(() => {
    vi.mocked(listInvoices).mockReset()
    vi.mocked(listCustomers).mockReset()
    vi.mocked(listCustomers).mockResolvedValue([
      { id: 'customer-1', name: 'Acme Co', email: null, phone: null, convertedFromLeadId: null, createdAt: '' },
    ])
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
  })

  it('lists invoices with their number, customer, status, and total', async () => {
    vi.mocked(listInvoices).mockResolvedValue([
      {
        id: 'invoice-1',
        number: 1,
        numberPrefix: 'INV-',
        customerId: 'customer-1',
        quotationId: null,
        status: 'sent',
        currencyCode: 'USD',
        subtotalAmount: 10000,
        taxTotalAmount: 1000,
        totalAmount: 11000,
        dueDate: '2026-12-01',
        notes: null,
        pdfStorageKey: 'key',
        sentAt: null,
        createdAt: '',
      },
    ])

    renderWithProviders(<InvoicesPage />)

    expect(await screen.findByText('INV-0001')).toBeInTheDocument()
    expect(screen.getByText('Acme Co')).toBeInTheDocument()
    expect(screen.getByText('sent')).toBeInTheDocument()
    expect(screen.getByText('110.00 USD')).toBeInTheDocument()
  })

  it('shows an empty state with no invoices', async () => {
    vi.mocked(listInvoices).mockResolvedValue([])

    renderWithProviders(<InvoicesPage />)

    expect(await screen.findByText('No invoices yet.')).toBeInTheDocument()
  })
})
