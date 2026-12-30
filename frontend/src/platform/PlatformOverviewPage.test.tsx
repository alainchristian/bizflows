import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlatformOverviewPage } from './PlatformOverviewPage.tsx'
import { usePlatformAuthStore } from './auth-store.ts'

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<typeof import('./api.ts')>('./api.ts')
  return {
    ...actual,
    getPlatformMe: vi.fn(),
    getPlatformOverview: vi.fn(),
  }
})

import { getPlatformMe, getPlatformOverview } from './api.ts'

function renderOverview() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/platform']}>
          <Routes>
            <Route path="/platform" element={<PlatformOverviewPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('PlatformOverviewPage (Part D)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePlatformAuthStore.getState().setAuth({
      accessToken: 'platform-jwt',
      user: {
        id: 'p-1',
        email: 'owner@platform.test',
        fullName: 'Platform Owner',
        role: 'owner',
        lastLoginAt: null,
      },
    })
    vi.mocked(getPlatformMe).mockResolvedValue({
      id: 'p-1',
      email: 'owner@platform.test',
      fullName: 'Platform Owner',
      role: 'owner',
      lastLoginAt: null,
    })
  })

  it('renders state/plan counts, suspended count, multi-currency 12-month UTC revenue, and 14-day expiring links', async () => {
    vi.mocked(getPlatformOverview).mockResolvedValue({
      businesses: {
        total: 12,
        suspended: 2,
        bySubscriptionState: { trialing: 4, active: 5, free: 2, expired: 1 },
        byPlan: { free: 3, starter: 4, business: 5 },
      },
      revenueLast12MonthsUtc: {
        currencies: ['EUR', 'USD'],
        months: [
          {
            month: '2026-11',
            totalsByCurrency: {
              EUR: { amount: 2000, paymentCount: 1 },
              USD: { amount: 3500, paymentCount: 2 },
            },
          },
          {
            month: '2026-12',
            totalsByCurrency: {
              USD: { amount: 1500, paymentCount: 1 },
            },
          },
        ],
      },
      expiringNext14Days: [
        {
          organizationId: 'org-soon-1',
          organizationName: 'Alpha Bakery',
          status: 'active',
          subscriptionState: 'trialing',
          planCode: 'business',
          endingKind: 'trial',
          endsAt: '2027-01-02T12:00:00.000Z',
        },
        {
          organizationId: 'org-soon-2',
          organizationName: 'Beta Logistics',
          status: 'active',
          subscriptionState: 'active',
          planCode: 'starter',
          endingKind: 'paid',
          endsAt: '2027-01-08T12:00:00.000Z',
        },
      ],
    })

    renderOverview()

    expect(await screen.findByText('Businesses by subscription state')).toBeInTheDocument()
    expect(screen.getByText('Businesses by plan')).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('EUR')).toBeInTheDocument()
    expect(screen.getByText('USD')).toBeInTheDocument()
    expect(screen.getByText('2026-11')).toBeInTheDocument()
    expect(screen.getByText('2026-12')).toBeInTheDocument()

    const alphaLink = screen.getByRole('link', { name: 'Alpha Bakery' })
    expect(alphaLink).toHaveAttribute('href', '/platform/organizations/org-soon-1')
    const betaLink = screen.getByRole('link', { name: 'Beta Logistics' })
    expect(betaLink).toHaveAttribute('href', '/platform/organizations/org-soon-2')
  })
})
