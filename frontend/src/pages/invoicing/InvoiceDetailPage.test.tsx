import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { InvoiceDetailPage } from './InvoiceDetailPage.tsx'

vi.mock('../../features/crm/api.ts', () => ({
  getCustomer: vi.fn(),
}))
vi.mock('../../features/document-sharing/api.ts', () => ({
  getInvoiceShareLink: vi.fn(),
  createInvoiceShareLink: vi.fn(),
  revokeInvoiceShareLink: vi.fn(),
}))
vi.mock('../../features/invoicing/api.ts', () => ({
  getInvoice: vi.fn(),
  issueInvoice: vi.fn(),
  sendInvoice: vi.fn(),
  voidInvoice: vi.fn(),
  getInvoicePdfUrl: vi.fn(),
  listCreditNotes: vi.fn().mockResolvedValue([]),
  createCreditNote: vi.fn(),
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
  getCurrentOrganization: vi.fn().mockResolvedValue({
    id: 'org-1',
    name: 'Demo',
    countryCode: 'US',
    baseCurrency: 'USD',
    timezone: 'UTC',
    industry: null,
    status: 'active',
    settings: {
      id: 's-1',
      organizationId: 'org-1',
      dateFormat: 'YYYY-MM-DD',
      invoiceNumberPrefix: 'INV-',
      invoiceNumberNext: 1,
      taxInclusivePricing: false,
      logoUrl: null,
    },
  }),
  listMyOrganizations: vi.fn().mockResolvedValue([
    { id: 'org-1', name: 'Demo', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
  ]),
}))

import { getCustomer } from '../../features/crm/api.ts'
import {
  createInvoiceShareLink,
  getInvoiceShareLink,
  revokeInvoiceShareLink,
} from '../../features/document-sharing/api.ts'
import { getInvoice, issueInvoice, sendInvoice } from '../../features/invoicing/api.ts'

function renderDetail() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/invoices/inv-1']}>
          <Routes>
            <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

const baseInvoice = {
  id: 'inv-1',
  number: 1,
  numberPrefix: 'INV-',
  customerId: 'cust-1',
  quotationId: null,
  status: 'draft' as const,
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
  emailedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  items: [],
}

describe('InvoiceDetailPage (INSTRUCTION-013 Part B)', () => {
  beforeEach(() => {
    vi.mocked(getCustomer).mockReset()
    vi.mocked(getInvoice).mockReset()
    vi.mocked(issueInvoice).mockReset()
    vi.mocked(sendInvoice).mockReset()
    vi.mocked(getInvoiceShareLink).mockReset().mockResolvedValue({
      active: false,
      url: null,
      createdAt: null,
    })
    vi.mocked(createInvoiceShareLink).mockReset()
    vi.mocked(revokeInvoiceShareLink).mockReset()
    useOrganizationStore.setState({ currentOrganizationId: 'org-1' })
  })

  it('shows Issue (with confirmation) and Issue and email on drafts, and allows issuing when customer has no email', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'No Email Client',
      email: null,
      phone: null,
      convertedFromLeadId: null,
      createdAt: '',
      contacts: [],
      notes: [],
    })
    vi.mocked(getInvoice).mockResolvedValue(baseInvoice)
    vi.mocked(issueInvoice).mockResolvedValue({
      ...baseInvoice,
      status: 'sent',
      pdfStorageKey: 'org/org-1/invoices/inv-1/invoice-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: null,
    })

    renderDetail()

    const link = await screen.findByRole(
      'link',
      {
        name: /add an email address for No Email Client/i,
      },
      { timeout: 3000 },
    )
    expect(link).toHaveAttribute('href', '/crm/customers/cust-1')
    const issueBtn = screen.getByRole('button', { name: 'Issue' })
    const issueAndEmailBtn = screen.getByRole('button', { name: 'Issue and email' })
    expect(issueBtn).toBeEnabled()
    expect(issueAndEmailBtn).toBeDisabled()

    await userEvent.click(issueBtn)
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByText(/can no longer be edited/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Issue invoice' }))
    await waitFor(() => expect(issueInvoice).toHaveBeenCalledWith('inv-1'))
  })

  it('shows Issued status, Download PDF, Not emailed yet / Email to customer, and Emailed on / Email again', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Acme Co',
      email: 'billing@acme.test',
      phone: null,
      convertedFromLeadId: null,
      createdAt: '',
      contacts: [],
      notes: [],
    })
    vi.mocked(getInvoice).mockResolvedValue({
      ...baseInvoice,
      status: 'sent',
      pdfStorageKey: 'org/org-1/invoices/inv-1/invoice-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: null,
    })
    vi.mocked(sendInvoice).mockResolvedValue({
      ...baseInvoice,
      status: 'sent',
      pdfStorageKey: 'org/org-1/invoices/inv-1/invoice-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: '2026-12-30T12:00:00.000Z',
    })

    const r1 = renderDetail()
    expect(await screen.findByText('Issued')).toBeInTheDocument()
    expect(screen.getByText(/Not emailed yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument()
    const emailBtn = screen.getByRole('button', { name: 'Email to customer' })
    await userEvent.click(emailBtn)
    await waitFor(() => expect(sendInvoice).toHaveBeenCalledWith('inv-1'))
    r1.unmount()

    vi.mocked(getInvoice).mockResolvedValue({
      ...baseInvoice,
      status: 'sent',
      pdfStorageKey: 'org/org-1/invoices/inv-1/invoice-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: '2026-12-30T12:00:00.000Z',
    })
    const r2 = renderDetail()
    expect(await screen.findByText(/Emailed on 2026-12-30/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Email again' })).toBeEnabled()
    r2.unmount()
  })

  it('supports Share link, Copy link, and confirmed Turn off link, and removes Payment link (INSTRUCTION-014 Part B)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Acme Co',
      email: 'billing@acme.test',
      phone: null,
      convertedFromLeadId: null,
      createdAt: '',
      contacts: [],
      notes: [],
    })
    vi.mocked(getInvoice).mockResolvedValue({
      ...baseInvoice,
      status: 'sent',
      pdfStorageKey: 'org/org-1/invoices/inv-1/invoice-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: null,
    })
    vi.mocked(createInvoiceShareLink).mockResolvedValue({
      active: true,
      url: 'http://localhost:5173/d/abc123token',
      createdAt: '2026-12-30T11:00:00.000Z',
    })
    vi.mocked(revokeInvoiceShareLink).mockResolvedValue({
      active: false,
      url: null,
      createdAt: null,
    })

    renderDetail()

    expect(await screen.findByText('Issued')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Payment link' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Share link' }))
    await waitFor(() => expect(createInvoiceShareLink).toHaveBeenCalledWith('inv-1'))
    expect(await screen.findByTestId('share-link-url')).toHaveTextContent(
      'http://localhost:5173/d/abc123token',
    )
    // G2: "Share link" button is hidden while an active link is shown
    expect(screen.queryByRole('button', { name: 'Share link' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('http://localhost:5173/d/abc123token')

    await userEvent.click(screen.getByRole('button', { name: 'Turn off link' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    const confirmButtons = screen.getAllByRole('button', { name: 'Turn off link' })
    await userEvent.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(revokeInvoiceShareLink).toHaveBeenCalledWith('inv-1'))
    // G2: "Share link" button reappears once the link is turned off
    expect(await screen.findByRole('button', { name: 'Share link' })).toBeInTheDocument()
  })
})
