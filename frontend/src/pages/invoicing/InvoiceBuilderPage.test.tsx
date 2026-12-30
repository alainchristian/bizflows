import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { InvoiceBuilderPage } from './InvoiceBuilderPage.tsx'

vi.mock('../../features/invoicing/api.ts', () => ({
  createInvoice: vi.fn(),
  getInvoice: vi.fn(),
  updateInvoice: vi.fn(),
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
import { createInvoice, getInvoice } from '../../features/invoicing/api.ts'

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

  it('Part A: shows the saved customer and line item on draft edit even when customer and catalog lists arrive after the draft', async () => {
    vi.mocked(getInvoice).mockResolvedValue({
      id: 'inv-draft-1',
      number: 7,
      numberPrefix: 'INV-',
      customerId: 'customer-1',
      quotationId: null,
      status: 'draft',
      currencyCode: 'USD',
      subtotalAmount: 20000,
      taxTotalAmount: 0,
      totalAmount: 20000,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: 20000,
      dueDate: '2027-02-15',
      notes: 'Draft note',
      pdfStorageKey: null,
      sentAt: null,
      createdAt: '2026-12-30T00:00:00.000Z',
      items: [
        {
          id: 'line-1',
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

    // Delay both option lists so they resolve AFTER the draft invoice has already called reset()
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
          <MemoryRouter initialEntries={['/invoices/inv-draft-1/edit']}>
            <Routes>
              <Route path="/invoices/:id/edit" element={<InvoiceBuilderPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </Theme>,
    )

    // Wait for draft invoice to load and populate dueDate BEFORE lists resolve
    await waitFor(() =>
      expect((screen.getByLabelText('Due date') as HTMLInputElement).value).toBe('2027-02-15'),
    )

    // Now resolve the delayed customer and catalog lists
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
