import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { useThemeStore } from '../../stores/theme-store.ts'
import { PublicDocumentPage } from './PublicDocumentPage.tsx'

function renderPublicRoute(token: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/d/${token}`]}>
          <Routes>
            <Route path="/d/:token" element={<PublicDocumentPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('PublicDocumentPage (INSTRUCTION-014 Part B)', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    useAuthStore.getState().clearAuth()
    useOrganizationStore.getState().clearCurrentOrganizationId()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders an issued invoice with all A4 fields, Issued label, Download PDF, no menu, and no auth/org headers even when signed in', async () => {
    // Simulate a signed-in user visiting a public link
    useAuthStore.getState().setAuth({
      accessToken: 'secret-user-jwt-token',
      refreshToken: 'secret-refresh-token',
      user: {
        id: 'u-1',
        email: 'owner@acme.test',
        fullName: 'Owner',
        emailVerified: true,
        emailVerifiedAt: '2026-01-01T00:00:00.000Z',
      },
    })
    useOrganizationStore.getState().setCurrentOrganizationId('org-999')

    const pdfBlob = new Blob(['%PDF-1.4 fake'], { type: 'application/pdf' })
    const createObjectURL = vi.fn(() => 'blob:fake-pdf')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            documentType: 'invoice',
            businessName: 'Acme Studio',
            customerName: 'Blue Sky Ltd',
            documentNumber: 'INV-0042',
            issueDate: '2026-12-30',
            dueDate: '2027-01-30',
            status: 'sent',
            totalAmount: 100000,
            paidAmount: 25000,
            creditedAmount: 5000,
            balanceDue: 70000,
            currency: 'USD',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'Content-Disposition': 'attachment; filename="invoice-INV-0042.pdf"' }),
        blob: async () => pdfBlob,
      })

    renderPublicRoute('test-token-123')

    expect(await screen.findByText('Acme Studio')).toBeInTheDocument()
    expect(screen.getByText('Invoice INV-0042')).toBeInTheDocument()
    expect(screen.getByText('Issued')).toBeInTheDocument()
    expect(screen.queryByText(/^sent$/i)).not.toBeInTheDocument()
    expect(screen.getByText('Blue Sky Ltd')).toBeInTheDocument()
    expect(screen.getByText('2026-12-30')).toBeInTheDocument()
    expect(screen.getByText('2027-01-30')).toBeInTheDocument()
    expect(screen.getByText('USD')).toBeInTheDocument()
    expect(screen.getByText(/^1,000\.00/)).toBeInTheDocument()
    expect(screen.getByText(/^250\.00/)).toBeInTheDocument()
    expect(screen.getByText(/^50\.00/)).toBeInTheDocument()
    expect(screen.getByText(/^700\.00/)).toBeInTheDocument()

    // No menu and no sign-in prompt
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.queryByText(/sign in/i)).not.toBeInTheDocument()

    // Download PDF works and sends no Authorization or X-Organization-Id header
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))

    for (const [, init] of fetchMock.mock.calls) {
      const headers = (init as RequestInit | undefined)?.headers as Record<string, string> | undefined
      expect(headers?.Authorization).toBeUndefined()
      expect(headers?.['X-Organization-Id']).toBeUndefined()
    }
  })

  it('renders a quotation with Valid until, Issued label, and Download PDF', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          documentType: 'quotation',
          businessName: 'Acme Studio',
          customerName: 'Green Leaf Co',
          documentNumber: 'Q-0007',
          issueDate: '2026-12-28',
          validUntil: '2027-01-15',
          status: 'sent',
          totalAmount: 45000,
          currency: 'USD',
          canRespond: true,
          respondedAt: null,
          responseOutcome: null,
        }),
    })

    renderPublicRoute('quote-token-456')

    expect(await screen.findByText('Quotation Q-0007')).toBeInTheDocument()
    expect(screen.getByText('Issued')).toBeInTheDocument()
    expect(screen.getByText('Valid until')).toBeInTheDocument()
    expect(screen.getByText('2027-01-15')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
  })

  it('accepts a quotation via confirmation dialog, shows result and date, and sends no auth/org headers (INSTRUCTION-015 Part B)', async () => {
    useAuthStore.getState().setAuth({
      accessToken: 'secret-jwt',
      refreshToken: 'secret-refresh',
      user: {
        id: 'u-1',
        email: 'owner@acme.test',
        fullName: 'Owner',
        emailVerified: true,
        emailVerifiedAt: '2026-01-01T00:00:00.000Z',
      },
    })
    useOrganizationStore.getState().setCurrentOrganizationId('org-999')

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            documentType: 'quotation',
            businessName: 'Acme Studio',
            customerName: 'Green Leaf Co',
            documentNumber: 'Q-0020',
            issueDate: '2026-12-28',
            validUntil: '2027-01-15',
            status: 'sent',
            totalAmount: 45000,
            currency: 'USD',
            canRespond: true,
            respondedAt: null,
            responseOutcome: null,
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            documentType: 'quotation',
            businessName: 'Acme Studio',
            customerName: 'Green Leaf Co',
            documentNumber: 'Q-0020',
            issueDate: '2026-12-28',
            validUntil: '2027-01-15',
            status: 'accepted',
            totalAmount: 45000,
            currency: 'USD',
            canRespond: false,
            respondedAt: '2026-12-30',
            responseOutcome: 'accepted',
          }),
      })

    renderPublicRoute('quote-accept-token')

    await userEvent.click(await screen.findByRole('button', { name: 'Accept' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveTextContent(/cannot be changed/i)
    expect(dialog).toHaveTextContent('Q-0020')
    expect(dialog).toHaveTextContent('450.00 USD')

    await userEvent.type(screen.getByLabelText(/Your name/i), 'Alice Buyer')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm accept' }))

    expect(await screen.findByText(/Quotation accepted on 2026-12-30/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Decline' })).not.toBeInTheDocument()

    for (const [, init] of fetchMock.mock.calls) {
      const headers = (init as RequestInit | undefined)?.headers as Record<string, string> | undefined
      expect(headers?.Authorization).toBeUndefined()
      expect(headers?.['X-Organization-Id']).toBeUndefined()
    }
  })

  it('declines a quotation with optional reason and handles 409 by reloading the document (INSTRUCTION-015 Part B)', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            documentType: 'quotation',
            businessName: 'Acme Studio',
            customerName: 'Green Leaf Co',
            documentNumber: 'Q-0021',
            issueDate: '2026-12-28',
            validUntil: '2027-01-15',
            status: 'sent',
            totalAmount: 45000,
            currency: 'USD',
            canRespond: true,
            respondedAt: null,
            responseOutcome: null,
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        statusText: 'Conflict',
        text: async () =>
          JSON.stringify({
            statusCode: 409,
            message: 'This quotation has already been accepted',
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            documentType: 'quotation',
            businessName: 'Acme Studio',
            customerName: 'Green Leaf Co',
            documentNumber: 'Q-0021',
            issueDate: '2026-12-28',
            validUntil: '2027-01-15',
            status: 'accepted',
            totalAmount: 45000,
            currency: 'USD',
            canRespond: false,
            respondedAt: '2026-12-30',
            responseOutcome: 'accepted',
          }),
      })

    renderPublicRoute('quote-conflict-token')

    await userEvent.click(await screen.findByRole('button', { name: 'Decline' }))
    await userEvent.type(screen.getByLabelText(/Your name/i), 'Bob Decliner')
    await userEvent.type(screen.getByLabelText(/Reason/i), 'Too expensive')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm decline' }))

    expect(
      await screen.findByText(/This quotation has already been accepted/i),
    ).toBeInTheDocument()
    expect(await screen.findByText(/Quotation accepted on 2026-12-30/i)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('shows closed notice with contact message and keeps Download PDF when validUntil has passed (INSTRUCTION-015 Part B)', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          documentType: 'quotation',
          businessName: 'Acme Studio',
          customerName: 'Late Client',
          documentNumber: 'Q-0022',
          issueDate: '2026-01-01',
          validUntil: '2026-01-15',
          status: 'sent',
          totalAmount: 45000,
          currency: 'USD',
          canRespond: false,
          respondedAt: null,
          responseOutcome: null,
        }),
    })

    renderPublicRoute('quote-expired-window-token')

    expect(
      await screen.findByText(/no longer open for a response.*contact Acme Studio/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Decline' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
  })

  it('closes dialog and shows Document not found when POST returns 404 (REVIEW-015 G3)', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            documentType: 'quotation',
            businessName: 'Acme Studio',
            customerName: 'Revoked Mid-View',
            documentNumber: 'Q-0030',
            issueDate: '2026-12-28',
            validUntil: '2027-01-15',
            status: 'sent',
            totalAmount: 45000,
            currency: 'USD',
            canRespond: true,
            respondedAt: null,
            responseOutcome: null,
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => JSON.stringify({ statusCode: 404, message: 'Document not found' }),
      })

    renderPublicRoute('revoked-while-open-token')

    await userEvent.click(await screen.findByRole('button', { name: 'Accept' }))
    await userEvent.type(screen.getByLabelText(/Your name/i), 'Alice Buyer')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm accept' }))

    expect(await screen.findByText('Document not found')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Decline' })).not.toBeInTheDocument()
  })

  it('shows Declined badge (not Rejected) for a declined quotation and rejects invisible names on screen (REVIEW-015 G1 & G4)', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          documentType: 'quotation',
          businessName: 'Acme Studio',
          customerName: 'Declined Client',
          documentNumber: 'Q-0031',
          issueDate: '2026-12-28',
          validUntil: '2027-01-15',
          status: 'rejected',
          totalAmount: 45000,
          currency: 'USD',
          canRespond: false,
          respondedAt: '2026-12-30',
          responseOutcome: 'declined',
        }),
    })

    const r1 = renderPublicRoute('declined-badge-token')
    expect(await screen.findByText('Declined')).toBeInTheDocument()
    expect(screen.queryByText('Rejected')).not.toBeInTheDocument()
    expect(screen.getByText(/Quotation declined on 2026-12-30/i)).toBeInTheDocument()
    r1.unmount()

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          documentType: 'quotation',
          businessName: 'Acme Studio',
          customerName: 'Space Client',
          documentNumber: 'Q-0032',
          issueDate: '2026-12-28',
          validUntil: '2027-01-15',
          status: 'sent',
          totalAmount: 45000,
          currency: 'USD',
          canRespond: true,
          respondedAt: null,
          responseOutcome: null,
        }),
    })

    const r2 = renderPublicRoute('invisible-name-token')
    await userEvent.click(await screen.findByRole('button', { name: 'Accept' }))
    await userEvent.type(screen.getByLabelText(/Your name/i), '\u00A0\u200B\u3000')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm accept' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 2 letters or numbers/i)
    // No POST sent
    expect(fetchMock).toHaveBeenCalledTimes(2)
    r2.unmount()
  })

  it('shows Cancelled notice and hides balance and Download PDF for a voided invoice', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          documentType: 'invoice',
          businessName: 'Acme Studio',
          customerName: 'Voided Client',
          documentNumber: 'INV-0099',
          issueDate: '2026-12-20',
          dueDate: '2027-01-20',
          status: 'void',
          totalAmount: 10000,
          currency: 'USD',
        }),
    })

    renderPublicRoute('void-token-789')

    expect(await screen.findByText('Cancelled')).toBeInTheDocument()
    expect(screen.getByText(/This invoice has been cancelled/i)).toBeInTheDocument()
    expect(screen.queryByText(/Balance due/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Download PDF' })).not.toBeInTheDocument()
  })

  it('shows Document not found without sign-in prompt on 404', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      text: async () => JSON.stringify({ statusCode: 404, message: 'Document not found' }),
    })

    renderPublicRoute('unknown-token')

    expect(await screen.findByText('Document not found')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.queryByText(/sign in/i)).not.toBeInTheDocument()
  })

  it('follows device prefers-color-scheme on /d/:token without changing or saving app theme (REVIEW-014 G3)', async () => {
    useThemeStore.setState({ mode: 'light' })
    localStorage.removeItem('bizflow-theme')
    document.documentElement.classList.remove('dark')

    const darkMatchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    vi.stubGlobal('matchMedia', darkMatchMedia)

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          documentType: 'quotation',
          businessName: 'Dark Device Co',
          customerName: 'Night Reader',
          documentNumber: 'Q-0011',
          issueDate: '2026-12-30',
          validUntil: '2027-01-30',
          status: 'sent',
          totalAmount: 15000,
          currency: 'USD',
        }),
    })

    const view = renderPublicRoute('dark-mode-token')
    expect(await screen.findByText('Dark Device Co')).toBeInTheDocument()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(view.container.querySelector('.radix-themes.dark')).not.toBeNull()
    // App theme store and localStorage must not be modified
    expect(useThemeStore.getState().mode).toBe('light')
    expect(localStorage.getItem('bizflow-theme')).toBeNull()

    // Unmounting restores documentElement to the app's own theme (light)
    view.unmount()
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    // Conversely, if app theme is dark but device prefers light, /d/:token renders light
    useThemeStore.setState({ mode: 'dark' })
    document.documentElement.classList.add('dark')
    const lightMatchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    vi.stubGlobal('matchMedia', lightMatchMedia)

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () =>
        JSON.stringify({
          documentType: 'quotation',
          businessName: 'Light Device Co',
          customerName: 'Day Reader',
          documentNumber: 'Q-0012',
          issueDate: '2026-12-30',
          validUntil: null,
          status: 'sent',
          totalAmount: 15000,
          currency: 'USD',
        }),
    })

    const view2 = renderPublicRoute('light-mode-token')
    expect(await screen.findByText('Light Device Co')).toBeInTheDocument()
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(useThemeStore.getState().mode).toBe('dark')
    view2.unmount()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    useThemeStore.setState({ mode: 'light' })
    document.documentElement.classList.remove('dark')
  })
})
