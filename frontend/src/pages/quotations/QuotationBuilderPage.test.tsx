import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { QuotationBuilderPage } from './QuotationBuilderPage.tsx'

vi.mock('../../features/quotations/api.ts', () => ({
  createQuotation: vi.fn(),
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
import { createQuotation } from '../../features/quotations/api.ts'

const ORG_ID = 'org-1'

describe('QuotationBuilderPage', () => {
  beforeEach(() => {
    vi.mocked(createQuotation).mockReset()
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

  it('creates a quotation with the selected customer, currency, and line item', async () => {
    vi.mocked(createQuotation).mockResolvedValue({
      id: 'quotation-1',
      number: 1,
      customerId: 'customer-1',
      status: 'draft',
      currencyCode: 'USD',
      subtotalAmount: 30000,
      taxTotalAmount: 0,
      totalAmount: 30000,
      validUntil: null,
      notes: null,
      pdfStorageKey: null,
      sentAt: null,
      respondedAt: null,
      createdAt: '',
      items: [],
    })

    const { container } = renderWithProviders(<QuotationBuilderPage />)

    await screen.findByText('Consulting Hour', { exact: false })

    // Radix Select renders a visually-hidden native <select> alongside its
    // custom popover trigger -- see CreateOrganizationPage.test.tsx for why
    // driving that is more reliable in jsdom than the portal-rendered popover.
    const [customerSelect, currencySelect, catalogItemSelect] =
      container.querySelectorAll('select')
    await userEvent.selectOptions(customerSelect, 'customer-1')
    await userEvent.selectOptions(currencySelect, 'USD')
    await userEvent.selectOptions(catalogItemSelect, 'catalog-1')

    await userEvent.click(screen.getByRole('button', { name: 'Create quotation' }))

    await waitFor(() => expect(createQuotation).toHaveBeenCalled())
    expect(vi.mocked(createQuotation).mock.calls[0][0]).toMatchObject({
      customerId: 'customer-1',
      currencyCode: 'USD',
      items: [{ catalogItemId: 'catalog-1', quantity: 1 }],
    })
  })
})
