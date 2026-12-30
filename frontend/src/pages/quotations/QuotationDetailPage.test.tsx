import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { QuotationDetailPage } from './QuotationDetailPage.tsx'

vi.mock('../../features/crm/api.ts', () => ({
  getCustomer: vi.fn(),
}))
vi.mock('../../features/document-sharing/api.ts', () => ({
  getQuotationShareLink: vi.fn(),
  createQuotationShareLink: vi.fn(),
  revokeQuotationShareLink: vi.fn(),
}))
vi.mock('../../features/invoicing/api.ts', () => ({
  convertQuotationToInvoice: vi.fn(),
}))
vi.mock('../../features/quotations/api.ts', () => ({
  getQuotation: vi.fn(),
  issueQuotation: vi.fn(),
  sendQuotation: vi.fn(),
  acceptQuotation: vi.fn(),
  rejectQuotation: vi.fn(),
  expireQuotation: vi.fn(),
  getQuotationPdfUrl: vi.fn(),
}))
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
}))

import { getCustomer } from '../../features/crm/api.ts'
import {
  createQuotationShareLink,
  getQuotationShareLink,
  revokeQuotationShareLink,
} from '../../features/document-sharing/api.ts'
import { getQuotation, issueQuotation, sendQuotation } from '../../features/quotations/api.ts'

function renderDetail() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/quotations/q-1']}>
          <Routes>
            <Route path="/quotations/:id" element={<QuotationDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

const baseQuotation = {
  id: 'q-1',
  number: 1,
  customerId: 'cust-1',
  status: 'draft' as const,
  currencyCode: 'USD',
  subtotalAmount: 10000,
  taxTotalAmount: 0,
  totalAmount: 10000,
  validUntil: null,
  notes: null,
  pdfStorageKey: null,
  sentAt: null,
  emailedAt: null,
  respondedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  items: [],
}

describe('QuotationDetailPage (INSTRUCTION-013 Part B)', () => {
  beforeEach(() => {
    vi.mocked(getCustomer).mockReset()
    vi.mocked(getQuotation).mockReset()
    vi.mocked(issueQuotation).mockReset()
    vi.mocked(sendQuotation).mockReset()
    vi.mocked(getQuotationShareLink).mockReset().mockResolvedValue({
      active: false,
      url: null,
      createdAt: null,
    })
    vi.mocked(createQuotationShareLink).mockReset()
    vi.mocked(revokeQuotationShareLink).mockReset()
    useOrganizationStore.setState({ currentOrganizationId: 'org-1' })
  })

  it('shows Issue (with confirmation) and disabled Issue and email when customer has no email', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Walk-in Client',
      email: null,
      phone: null,
      convertedFromLeadId: null,
      createdAt: '',
      contacts: [],
      notes: [],
    })
    vi.mocked(getQuotation).mockResolvedValue(baseQuotation)
    vi.mocked(issueQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'sent',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: null,
    })

    renderDetail()

    const link = await screen.findByRole(
      'link',
      {
        name: /add an email address for Walk-in Client/i,
      },
      { timeout: 3000 },
    )
    expect(link).toHaveAttribute('href', '/crm/customers/cust-1')
    const issueBtn = screen.getByRole('button', { name: 'Issue' })
    expect(issueBtn).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Issue and email' })).toBeDisabled()

    await userEvent.click(issueBtn)
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByText(/can no longer be edited/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Issue quotation' }))
    await waitFor(() => expect(issueQuotation).toHaveBeenCalledWith('q-1'))
  })

  it('shows Issued status, Download PDF, Not emailed yet / Email to customer, and Emailed on / Email again', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Acme Co',
      email: 'quotes@acme.test',
      phone: null,
      convertedFromLeadId: null,
      createdAt: '',
      contacts: [],
      notes: [],
    })
    vi.mocked(getQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'sent',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: null,
    })
    vi.mocked(sendQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'sent',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: '2026-12-30T12:00:00.000Z',
    })

    const r1 = renderDetail()
    expect(await screen.findByText('Issued')).toBeInTheDocument()
    expect(screen.getByText(/Not emailed yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Email to customer' }))
    await waitFor(() => expect(sendQuotation).toHaveBeenCalledWith('q-1'))
    r1.unmount()

    vi.mocked(getQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'sent',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: '2026-12-30T12:00:00.000Z',
    })
    const r2 = renderDetail()
    expect(await screen.findByText(/Emailed on 2026-12-30/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Email again' })).toBeEnabled()
    r2.unmount()
  })

  it('supports Share link, Copy link, and confirmed Turn off link on issued quotations (INSTRUCTION-014 Part B)', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Acme Co',
      email: 'quotes@acme.test',
      phone: null,
      convertedFromLeadId: null,
      createdAt: '',
      contacts: [],
      notes: [],
    })
    vi.mocked(getQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'sent',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      emailedAt: null,
    })
    vi.mocked(createQuotationShareLink).mockResolvedValue({
      active: true,
      url: 'http://localhost:5173/d/quote789token',
      createdAt: '2026-12-30T11:00:00.000Z',
    })
    vi.mocked(revokeQuotationShareLink).mockResolvedValue({
      active: false,
      url: null,
      createdAt: null,
    })

    renderDetail()

    expect(await screen.findByText('Issued')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Share link' }))
    await waitFor(() => expect(createQuotationShareLink).toHaveBeenCalledWith('q-1'))
    expect(await screen.findByTestId('share-link-url')).toHaveTextContent(
      'http://localhost:5173/d/quote789token',
    )
    // G2: "Share link" button is hidden while an active link is shown
    expect(screen.queryByRole('button', { name: 'Share link' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('http://localhost:5173/d/quote789token')

    await userEvent.click(screen.getByRole('button', { name: 'Turn off link' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    const confirmButtons = screen.getAllByRole('button', { name: 'Turn off link' })
    await userEvent.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(revokeQuotationShareLink).toHaveBeenCalledWith('q-1'))
    // G2: "Share link" button reappears once the link is turned off
    expect(await screen.findByRole('button', { name: 'Share link' })).toBeInTheDocument()
  })

  it('shows customer share-link acceptance, decline with reason, and staff attribution in business timezone (INSTRUCTION-015 Part B)', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Acme Co',
      email: 'quotes@acme.test',
      phone: null,
      convertedFromLeadId: null,
      createdAt: '',
      contacts: [],
      notes: [],
    })

    // 1. Accepted via share link
    vi.mocked(getQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'accepted',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      respondedAt: '2026-12-30T14:35:00.000Z',
      responseSource: 'share_link',
      responderName: 'Alice Buyer',
      responseReason: null,
    })
    const r1 = renderDetail()
    expect(await screen.findByTestId('quotation-response-summary')).toHaveTextContent(
      'Accepted by Alice Buyer via share link on 2026-12-30 14:35.',
    )
    r1.unmount()

    // 2. Declined via share link with reason
    vi.mocked(getQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'rejected',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      respondedAt: '2026-12-30T15:10:00.000Z',
      responseSource: 'share_link',
      responderName: 'Bob Decliner',
      responseReason: 'Budget frozen',
    })
    const r2 = renderDetail()
    const summary2 = await screen.findByTestId('quotation-response-summary')
    expect(summary2).toHaveTextContent(
      'Declined by Bob Decliner via share link on 2026-12-30 15:10.',
    )
    expect(summary2).toHaveTextContent('Reason: Budget frozen')
    r2.unmount()

    // 3. Staff answer
    vi.mocked(getQuotation).mockResolvedValue({
      ...baseQuotation,
      status: 'accepted',
      pdfStorageKey: 'org/org-1/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-30T10:00:00.000Z',
      respondedAt: '2026-12-30T16:00:00.000Z',
      responseSource: 'staff',
      responderName: null,
      responseReason: null,
    })
    const r3 = renderDetail()
    expect(await screen.findByTestId('quotation-response-summary')).toHaveTextContent(
      'Accepted (recorded by staff) on 2026-12-30 16:00.',
    )
    r3.unmount()
  })
})
