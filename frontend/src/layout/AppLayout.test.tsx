import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'
import { AppLayout } from './AppLayout.tsx'

vi.mock('../features/organizations/api.ts', () => ({
  getCurrentOrganization: vi.fn(),
  listMyOrganizations: vi.fn(),
}))

import { getCurrentOrganization, listMyOrganizations } from '../features/organizations/api.ts'

function renderLayout() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/overview']}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/overview" element={<div>Overview Content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('AppLayout suspension banner (T4)', () => {
  beforeEach(() => {
    vi.mocked(getCurrentOrganization).mockReset()
    vi.mocked(listMyOrganizations).mockResolvedValue([
      {
        id: 'org-1',
        name: 'Acme Studio',
        countryCode: 'US',
        baseCurrency: 'USD',
        role: 'owner',
      },
    ])
    useAuthStore.getState().setAuth({
      accessToken: 'tenant-jwt',
      refreshToken: 'tenant-refresh',
      user: { id: 'u-1', email: 'jane@acme.test', fullName: 'Jane Doe' },
    })
    useOrganizationStore.getState().setCurrentOrganizationId('org-1')
  })

  it('shows the permanent suspension banner when the current organization is suspended', async () => {
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Studio',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      status: 'suspended',
      settings: {
        id: 's-1',
        organizationId: 'org-1',
        dateFormat: 'YYYY-MM-DD',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 1,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })

    renderLayout()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This business is suspended. You can view and download, but not make changes.',
    )
  })

  it('shows the expired banner with a link to Plan & billing when expired', async () => {
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Studio',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      status: 'active',
      subscription: {
        state: 'expired',
        planCode: 'free',
        daysLeft: 0,
        trialEndsAt: null,
        paidUntil: null,
        graceEndsAt: null,
        inGracePeriod: false,
      },
      settings: {
        id: 's-1',
        organizationId: 'org-1',
        dateFormat: 'YYYY-MM-DD',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 1,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })

    renderLayout()

    expect(await screen.findByRole('alert')).toHaveTextContent(/expired/i)
    expect(screen.getAllByRole('link', { name: /plan & billing/i }).length).toBeGreaterThanOrEqual(
      1,
    )
  })

  it('shows the expiring-soon banner in the last 7 days of a trial', async () => {
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Studio',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      status: 'active',
      subscription: {
        state: 'trialing',
        planCode: 'business',
        daysLeft: 5,
        trialEndsAt: '2027-01-03T00:00:00.000Z',
        paidUntil: null,
        graceEndsAt: null,
        inGracePeriod: false,
      },
      settings: {
        id: 's-1',
        organizationId: 'org-1',
        dateFormat: 'YYYY-MM-DD',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 1,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })

    renderLayout()

    expect(await screen.findByRole('status')).toHaveTextContent(/trial ends in 5 day/i)
  })

  it('does not show the trial-ends warning when a payment was already recorded during the trial', async () => {
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Studio',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      status: 'active',
      subscription: {
        state: 'trialing',
        planCode: 'business',
        daysLeft: 3,
        trialEndsAt: '2027-01-01T00:00:00.000Z',
        paidUntil: '2027-03-01T00:00:00.000Z',
        graceEndsAt: '2027-03-08T00:00:00.000Z',
        inGracePeriod: false,
      },
      settings: {
        id: 's-1',
        organizationId: 'org-1',
        dateFormat: 'YYYY-MM-DD',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 1,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })

    renderLayout()

    expect(await screen.findByText('Overview Content')).toBeInTheDocument()
    expect(screen.queryByText(/trial ends/i)).not.toBeInTheDocument()
  })

  it('shows the Reports navigation item for owners and admins and hides it for members', async () => {
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Studio',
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
    })

    const ownerView = renderLayout()
    expect(await screen.findAllByRole('link', { name: 'Reports' })).not.toHaveLength(0)
    ownerView.unmount()

    vi.mocked(listMyOrganizations).mockResolvedValue([
      {
        id: 'org-1',
        name: 'Acme Studio',
        countryCode: 'US',
        baseCurrency: 'USD',
        role: 'member',
      },
    ])

    renderLayout()
    expect(await screen.findByText('Overview Content')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument()
  })
})
