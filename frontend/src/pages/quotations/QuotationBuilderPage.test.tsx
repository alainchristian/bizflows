import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { QuotationBuilderPage } from './QuotationBuilderPage.tsx'

vi.mock('../../features/quotations/api.ts', () => ({
  createQuotation: vi.fn(),
  getQuotation: vi.fn(),
  updateQuotation: vi.fn(),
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
import { createQuotation, getQuotation } from '../../features/quotations/api.ts'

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

  it('Part A: shows the saved customer and line item on draft edit even when customer and catalog lists arrive after the draft', async () => {
    vi.mocked(getQuotation).mockResolvedValue({
      id: 'quote-draft-1',
      number: 3,
      customerId: 'customer-1',
      status: 'draft',
      currencyCode: 'USD',
      subtotalAmount: 20000,
      taxTotalAmount: 0,
      totalAmount: 20000,
      validUntil: '2027-03-01',
      notes: 'Scope draft',
      pdfStorageKey: null,
      sentAt: null,
      respondedAt: null,
      createdAt: '2026-12-30T00:00:00.000Z',
      items: [
        {
          id: 'qline-1',
          position: 0,
          catalogItemId: 'catalog-1',
          name: 'Consulting Hour',
          description: null,
          quantity: 2,
          unitPriceAmount: 10000,
          lineAmount: 20000,
          taxRuleId: null,
          taxRuleName: null,
          taxRateBasisPoints: 0,
          taxIsInclusive: false,
          lineTaxableAmount: 20000,
          lineTaxAmount: 0,
          lineTotalAmount: 20000,
        },
      ],
    })

    let resolveCustomers!: (v: Awaited<ReturnType<typeof listCustomers>>) => void
    let resolveCatalog!: (v: Awaited<ReturnType<typeof listCatalogItems>>) => void
    vi.mocked(listCustomers).mockReturnValue(
      new Promise((res) => {
        resolveCustomers = res
      }),
    )
    vi.mocked(listCatalogItems).mockReturnValue(
      new Promise((res) => {
        resolveCatalog = res
      }),
    )

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <Theme>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/quotations/quote-draft-1/edit']}>
            <Routes>
              <Route path="/quotations/:id/edit" element={<QuotationBuilderPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </Theme>,
    )

    await waitFor(() =>
      expect((screen.getByLabelText('Valid until') as HTMLInputElement).value).toBe('2027-03-01'),
    )

    resolveCustomers([
      { id: 'customer-1', name: 'Acme Co', email: 'acme@test.com', phone: null, convertedFromLeadId: null, createdAt: '' },
    ])
    resolveCatalog([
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

    await waitFor(() => {
      expect((screen.getByLabelText('Customer') as HTMLSelectElement).value).toBe('customer-1')
      expect((screen.getByLabelText('Currency') as HTMLSelectElement).value).toBe('USD')
      expect((screen.getByLabelText('Line item 1') as HTMLSelectElement).value).toBe('catalog-1')
    })
  })
})
