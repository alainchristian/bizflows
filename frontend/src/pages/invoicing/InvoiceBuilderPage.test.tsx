import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { InvoiceBuilderPage } from './InvoiceBuilderPage.tsx'

vi.mock('../../features/invoicing/api.ts', () => ({
  createInvoice: vi.fn(),
}))
vi.mock('../../features/crm/api.ts', () => ({
  listCustomers: vi.fn(),
}))
vi.mock('../../features/catalog/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../../features/catalog/api.ts')>(
    '../../features/catalog/api.ts',
  )
  return { ...actual, listCatalogItems: vi.fn() }
})

import { listCatalogItems } from '../../features/catalog/api.ts'
import { listCustomers } from '../../features/crm/api.ts'
import { createInvoice } from '../../features/invoicing/api.ts'

const ORG_ID = 'org-1'

describe('InvoiceBuilderPage', () => {
  beforeEach(() => {
    vi.mocked(createInvoice).mockReset()
    vi.mocked(listCustomers).mockReset()
    vi.mocked(listCatalogItems).mockReset()
    vi.mocked(listCustomers).mockResolvedValue([
      { id: 'customer-1', name: 'Acme Co', email: null, phone: null, convertedFromLeadId: null, createdAt: '' },
    ])
    vi.mocked(listCatalogItems).mockResolvedValue([
      {
        id: 'catalog-1',
        name: 'Consulting Hour',
        description: null,
        type: 'service',
        priceAmount: 10000,
        currencyCode: 'USD',
        sku: null,
        isActive: true,
        taxRuleId: null,
        createdAt: '',
      },
    ])
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
  })

  it('creates an invoice with the selected customer, currency, due date, and line item', async () => {
    vi.mocked(createInvoice).mockResolvedValue({
      id: 'invoice-1',
      number: 1,
      numberPrefix: 'INV-',
      customerId: 'customer-1',
      quotationId: null,
      status: 'draft',
      currencyCode: 'USD',
      subtotalAmount: 10000,
      taxTotalAmount: 0,
      totalAmount: 10000,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: 10000,
      dueDate: '2026-12-01',
      notes: null,
      pdfStorageKey: null,
      sentAt: null,
      createdAt: '',
      items: [],
    })

    const { container } = renderWithProviders(<InvoiceBuilderPage />)

    await screen.findByText('Consulting Hour', { exact: false })

    const [customerSelect, currencySelect, catalogItemSelect] =
      container.querySelectorAll('select')
    await userEvent.selectOptions(customerSelect, 'customer-1')
    await userEvent.selectOptions(currencySelect, 'USD')
    await userEvent.selectOptions(catalogItemSelect, 'catalog-1')
    await userEvent.type(screen.getByLabelText('Due date'), '2026-12-01')

    await userEvent.click(screen.getByRole('button', { name: 'Create invoice' }))

    await waitFor(() => expect(createInvoice).toHaveBeenCalled())
    expect(vi.mocked(createInvoice).mock.calls[0][0]).toMatchObject({
      customerId: 'customer-1',
      currencyCode: 'USD',
      dueDate: '2026-12-01',
      items: [{ catalogItemId: 'catalog-1', quantity: 1 }],
    })
  })
})
