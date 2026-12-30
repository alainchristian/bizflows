import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { InvoiceDetailPage } from '../invoicing/InvoiceDetailPage.tsx'
import { QuotationDetailPage } from '../quotations/QuotationDetailPage.tsx'
import { CustomerDetailPage } from './CustomerDetailPage.tsx'

vi.mock('../../features/crm/api.ts', () => ({
  getCustomer: vi.fn(),
  updateCustomer: vi.fn(),
  addCustomerNote: vi.fn(),
  addCustomerContact: vi.fn(),
}))
vi.mock('../../features/invoicing/api.ts', () => ({
  listInvoices: vi.fn().mockResolvedValue([]),
  getInvoice: vi.fn(),
  issueInvoice: vi.fn(),
  sendInvoice: vi.fn(),
  voidInvoice: vi.fn(),
  getInvoicePdfUrl: vi.fn(),
  listCreditNotes: vi.fn().mockResolvedValue([]),
  createCreditNote: vi.fn(),
}))
vi.mock('../../features/quotations/api.ts', () => ({
  listQuotations: vi.fn().mockResolvedValue([]),
  getQuotation: vi.fn(),
  issueQuotation: vi.fn(),
  sendQuotation: vi.fn(),
  acceptQuotation: vi.fn(),
  rejectQuotation: vi.fn(),
  expireQuotation: vi.fn(),
  getQuotationPdfUrl: vi.fn(),
  convertQuotationToInvoice: vi.fn(),
}))
vi.mock('../../features/payments/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../../features/payments/api.ts')>(
    '../../features/payments/api.ts',
  )
  return {
    ...actual,
    listInvoicePayments: vi.fn().mockResolvedValue({
      invoiceId: 'inv-1',
      totalAmount: 10000,
      paidAmount: 0,
      remainingAmount: 10000,
      payments: [],
    }),
  }
})
vi.mock('../../features/organizations/api.ts', () => ({
  getCurrentOrganization: vi.fn(),
  listMyOrganizations: vi.fn().mockResolvedValue([
    { id: 'org-1', name: 'Demo', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
  ]),
}))

import { getCustomer, updateCustomer } from '../../features/crm/api.ts'
import { getInvoice, sendInvoice } from '../../features/invoicing/api.ts'
import { getCurrentOrganization } from '../../features/organizations/api.ts'
import { getQuotation, sendQuotation } from '../../features/quotations/api.ts'

const ORG_ID = 'org-1'

function renderRoute(path: string, element: React.ReactElement, routePattern: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={routePattern} element={element} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('CustomerDetailPage & no-email send links (Part B)', () => {
  beforeEach(() => {
    vi.mocked(getCustomer).mockReset()
    vi.mocked(updateCustomer).mockReset()
    vi.mocked(getInvoice).mockReset()
    vi.mocked(sendInvoice).mockReset()
    vi.mocked(getQuotation).mockReset()
    vi.mocked(sendQuotation).mockReset()
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: ORG_ID,
      name: 'Demo',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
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
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
  })

  it('edits a customer and clears email and phone', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Acme Co',
      email: 'old@acme.test',
      phone: '+1 555 0100',
      convertedFromLeadId: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      contacts: [],
      notes: [],
    })
    vi.mocked(updateCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Acme Global',
      email: null,
      phone: null,
      convertedFromLeadId: null,
      createdAt: '2026-12-01T00:00:00.000Z',
    })

    renderRoute('/crm/customers/cust-1', <CustomerDetailPage />, '/crm/customers/:id')

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const nameInput = await screen.findByLabelText('Name')
    const emailInput = screen.getByLabelText('Email')
    const phoneInput = screen.getByLabelText('Phone')

    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, 'Acme Global')
    await userEvent.clear(emailInput)
    await userEvent.clear(phoneInput)
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith('cust-1', {
        name: 'Acme Global',
        email: null,
        phone: null,
      }),
    )
  })

  it('links to the customer page when sending an invoice or quotation fails because customer has no email', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-no-email',
      name: 'No Email Client',
      email: null,
      phone: null,
      convertedFromLeadId: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      contacts: [],
      notes: [],
    })
    vi.mocked(getInvoice).mockResolvedValue({
      id: 'inv-1',
      number: 1,
      numberPrefix: 'INV-',
      customerId: 'cust-no-email',
      quotationId: null,
      status: 'draft',
      currencyCode: 'USD',
      subtotalAmount: 10000,
      taxTotalAmount: 0,
      totalAmount: 10000,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: 10000,
      dueDate: '2027-01-31',
      notes: null,
      pdfStorageKey: null,
      sentAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      items: [],
    })
    vi.mocked(sendInvoice).mockRejectedValue(
      new ApiError('Customer has no email address on file', 400),
    )

    const rInv = renderRoute('/invoices/inv-1', <InvoiceDetailPage />, '/invoices/:id')
    const invLink = await screen.findByRole('link', { name: /add an email address/i })
    expect(invLink).toHaveAttribute('href', '/crm/customers/cust-no-email')
    expect(screen.getByRole('button', { name: 'Issue and email' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Issue' })).toBeEnabled()
    rInv.unmount()

    vi.mocked(getQuotation).mockResolvedValue({
      id: 'q-1',
      number: 1,
      customerId: 'cust-no-email',
      status: 'draft',
      currencyCode: 'USD',
      subtotalAmount: 10000,
      taxTotalAmount: 0,
      totalAmount: 10000,
      validUntil: null,
      notes: null,
      pdfStorageKey: null,
      sentAt: null,
      respondedAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      items: [],
    })
    vi.mocked(sendQuotation).mockRejectedValue(
      new ApiError('Customer has no email address on file', 400),
    )

    const rQuote = renderRoute('/quotations/q-1', <QuotationDetailPage />, '/quotations/:id')
    const quoteLink = await screen.findByRole('link', { name: /add an email address/i })
    expect(quoteLink).toHaveAttribute('href', '/crm/customers/cust-no-email')
    expect(screen.getByRole('button', { name: 'Issue and email' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Issue' })).toBeEnabled()
    rQuote.unmount()
  })
})
