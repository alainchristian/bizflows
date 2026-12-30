import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { BillingPage } from './BillingPage.tsx'

vi.mock('../../features/organizations/api.ts', () => ({
  getCurrentOrganization: vi.fn().mockResolvedValue({
    id: 'org-1',
    name: 'Demo',
    countryCode: 'US',
    baseCurrency: 'JPY',
    timezone: 'UTC',
    status: 'active',
  }),
  getCurrentOrganizationBilling: vi.fn(),
  chooseFreePlan: vi.fn(),
}))

import {
  chooseFreePlan,
  getCurrentOrganizationBilling,
} from '../../features/organizations/api.ts'

function renderBilling() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <BillingPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

const expiredOwnerBilling = {
  planCode: 'free' as const,
  planName: 'Free',
  state: 'expired' as const,
  daysLeft: 0,
  inGracePeriod: false,
  trialEndsAt: '2026-12-01T00:00:00.000Z',
  paidUntil: null,
  graceEndsAt: null,
  freeChosenAt: null,
  isOwner: true,
  organizationCurrency: 'JPY',
  limits: { maxUsers: null, maxInvoicesPerMonth: null },
  usage: { users: 1, members: 1, pendingInvitations: 0, invoicesThisMonth: 3 },
  plans: [
    {
      code: 'free' as const,
      name: 'Free',
      displayCurrency: 'USD',
      displayMonthlyPrice: null,
      prices: [{ currency: 'USD', monthlyPrice: null }],
      maxUsers: 1,
      maxInvoicesPerMonth: 10,
    },
    {
      code: 'starter' as const,
      name: 'Starter',
      displayCurrency: 'JPY',
      displayMonthlyPrice: 200_000, // 2,000 JPY
      prices: [
        { currency: 'USD', monthlyPrice: 1500 },
        { currency: 'JPY', monthlyPrice: 200_000 },
      ],
      maxUsers: 3,
      maxInvoicesPerMonth: null,
    },
    {
      code: 'business' as const,
      name: 'Business',
      displayCurrency: 'USD',
      displayMonthlyPrice: 4900, // 49.00 USD fallback when JPY not set
      prices: [{ currency: 'USD', monthlyPrice: 4900 }],
      maxUsers: 10,
      maxInvoicesPerMonth: null,
    },
  ],
}

describe('BillingPage (T4 & E5)', () => {
  beforeEach(() => {
    vi.mocked(getCurrentOrganizationBilling).mockReset()
    vi.mocked(chooseFreePlan).mockReset()
    useOrganizationStore.getState().setCurrentOrganizationId('org-1')
  })

  it('displays business currency price when set, USD fallback otherwise, Price not set, contact note, and lets owner switch to Free when expired', async () => {
    vi.mocked(getCurrentOrganizationBilling).mockResolvedValue(expiredOwnerBilling)
    vi.mocked(chooseFreePlan).mockResolvedValue({
      ...expiredOwnerBilling,
      state: 'free',
      limits: { maxUsers: 1, maxInvoicesPerMonth: 10 },
    })

    renderBilling()

    expect(await screen.findByText('2,000 JPY')).toBeInTheDocument()
    expect(screen.getByText('49.00 USD')).toBeInTheDocument()
    expect(screen.getAllByText('Price not set').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/to pay, contact bizflow/i)).toBeInTheDocument()
    // R2: Expired business must NOT show "1 / Unlimited" or "3 / Unlimited"
    expect(screen.getAllByText(/\(no active plan\)/i)).toHaveLength(2)
    expect(screen.queryByText('1 / Unlimited')).not.toBeInTheDocument()
    expect(screen.queryByText('3 / Unlimited')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /switch to free/i }))
    await waitFor(() => expect(chooseFreePlan).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('1 / 1')).toBeInTheDocument()
    expect(screen.getByText('3 / 10')).toBeInTheDocument()
  })

  it('hides Switch to Free for non-owners even when expired', async () => {
    vi.mocked(getCurrentOrganizationBilling).mockResolvedValue({
      ...expiredOwnerBilling,
      isOwner: false,
    })

    renderBilling()

    expect(await screen.findByText('2,000 JPY')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /switch to free/i })).not.toBeInTheDocument()
  })

  it('shows which paid plan starts and on what date for a prepaid trial', async () => {
    vi.mocked(getCurrentOrganizationBilling).mockResolvedValue({
      ...expiredOwnerBilling,
      planCode: 'business',
      planName: 'Business',
      state: 'trialing',
      daysLeft: 12,
      trialEndsAt: '2027-01-15T00:00:00.000Z',
      paidUntil: '2027-03-15T00:00:00.000Z',
      upcomingPlanCode: 'starter',
      upcomingPlanName: 'Starter',
      upcomingPlanStartsAt: '2027-01-15T00:00:00.000Z',
      limits: { maxUsers: 10, maxInvoicesPerMonth: null },
    })

    renderBilling()

    expect(await screen.findByText(/your starter plan starts on/i)).toBeInTheDocument()
    expect(screen.getByText(/2027/)).toBeInTheDocument()
  })
})
