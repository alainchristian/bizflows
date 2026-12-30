import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlatformLayout } from './PlatformLayout.tsx'
import { PlatformOrganizationDetailPage } from './PlatformOrganizationDetailPage.tsx'
import { PlatformPlansPage } from './PlatformPlansPage.tsx'
import { RequirePlatformAuth } from './RequirePlatformAuth.tsx'
import { usePlatformAuthStore } from './auth-store.ts'

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<typeof import('./api.ts')>('./api.ts')
  return {
    ...actual,
    listPlatformPlans: vi.fn(),
    updatePlatformPlan: vi.fn(),
    getPlatformOrganization: vi.fn(),
    recordPlatformSubscriptionPayment: vi.fn(),
    cancelPlatformSubscriptionPayment: vi.fn(),
  }
})

import {
  cancelPlatformSubscriptionPayment,
  getPlatformOrganization,
  listPlatformPlans,
  PlatformApiError,
  recordPlatformSubscriptionPayment,
  updatePlatformPlan,
} from './api.ts'

function renderPlatform(initialEntries: string[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/platform" element={<RequirePlatformAuth />}>
              <Route element={<PlatformLayout />}>
                <Route path="plans" element={<PlatformPlansPage />} />
                <Route path="organizations/:id" element={<PlatformOrganizationDetailPage />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('Platform Plans & Subscription Payments UI (T4)', () => {
  beforeEach(() => {
    vi.mocked(listPlatformPlans).mockReset()
    vi.mocked(updatePlatformPlan).mockReset()
    vi.mocked(getPlatformOrganization).mockReset()
    vi.mocked(recordPlatformSubscriptionPayment).mockReset()
    vi.mocked(cancelPlatformSubscriptionPayment).mockReset()
    usePlatformAuthStore.getState().setAuth({
      accessToken: 'platform-jwt',
      user: {
        id: 'p-1',
        email: 'owner@bizflow.example',
        fullName: 'Platform Owner',
        role: 'owner',
        lastLoginAt: null,
      },
    })
  })

  it('adds a currency and saves USD and 0-decimal currency prices as integer hundredths on Plans page', async () => {
    vi.mocked(listPlatformPlans).mockResolvedValue([
      {
        code: 'starter',
        name: 'Starter',
        prices: [{ currency: 'USD', monthlyPrice: null }],
        maxUsers: 3,
        maxInvoicesPerMonth: null,
        updatedAt: '2026-12-29T10:00:00.000Z',
      },
    ])
    vi.mocked(updatePlatformPlan).mockResolvedValue({
      code: 'starter',
      name: 'Starter',
      prices: [
        { currency: 'USD', monthlyPrice: 1550 },
        { currency: 'JPY', monthlyPrice: 200_000 },
      ],
      maxUsers: 3,
      maxInvoicesPerMonth: null,
      updatedAt: '2026-12-29T11:00:00.000Z',
    })

    renderPlatform(['/platform/plans'])

    const usdInput = await screen.findByLabelText(/monthly price \(usd\)/i)
    await userEvent.type(usdInput, '15.50')

    await userEvent.selectOptions(screen.getByLabelText(/add currency for starter/i), 'JPY')
    await userEvent.click(screen.getByRole('button', { name: /add currency/i }))

    const jpyInput = await screen.findByLabelText(/monthly price \(jpy\)/i)
    await userEvent.type(jpyInput, '2000')
    await userEvent.click(screen.getByRole('button', { name: /save starter/i }))

    await waitFor(() =>
      expect(updatePlatformPlan).toHaveBeenCalledWith('starter', {
        name: 'Starter',
        prices: [
          { currency: 'USD', monthlyPrice: 1550 },
          { currency: 'JPY', monthlyPrice: 200_000 },
        ],
        maxUsers: 3,
        maxInvoicesPerMonth: null,
      }),
    )
    expect(await screen.findByText(/saved changes to starter/i)).toBeInTheDocument()
  })

  it('records a subscription payment in a chosen currency with Card method and updates payment history', async () => {
    const baseOrg = {
      id: 'org-1',
      name: 'Tokyo Studio',
      countryCode: 'JP',
      baseCurrency: 'JPY',
      timezone: 'Asia/Tokyo',
      industry: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      status: 'active' as const,
      memberCount: 1,
      ownerName: 'Kenji',
      ownerEmail: 'kenji@tokyo.test',
      planCode: 'free' as const,
      subscriptionState: 'expired' as const,
      trialEndsAt: null,
      paidUntil: null,
      suspendedReason: null,
      suspendedAt: null,
      members: [],
      subscriptionPayments: [],
    }
    const payment = {
      id: 'pay-1',
      organizationId: 'org-1',
      planCode: 'starter' as const,
      currency: 'JPY',
      amount: 200_000,
      months: 1,
      method: 'card' as const,
      reference: 'CARD-999',
      periodStart: '2026-12-29T12:00:00.000Z',
      periodEnd: '2027-01-29T12:00:00.000Z',
      recordedByPlatformUserId: 'p-1',
      recordedAt: '2026-12-29T12:00:00.000Z',
      cancelledAt: null,
      cancelledByPlatformUserId: null,
      cancellationReason: null,
    }
    vi.mocked(getPlatformOrganization).mockResolvedValue(baseOrg)
    vi.mocked(recordPlatformSubscriptionPayment).mockResolvedValue({
      payment,
      organization: {
        ...baseOrg,
        planCode: 'starter',
        subscriptionState: 'active',
        paidUntil: payment.periodEnd,
        subscriptionPayments: [payment],
      },
    })

    renderPlatform(['/platform/organizations/org-1'])

    await userEvent.selectOptions(await screen.findByLabelText(/^currency$/i), 'JPY')
    await userEvent.selectOptions(screen.getByLabelText(/^method$/i), 'card')
    await userEvent.type(screen.getByLabelText(/amount/i), '2000')
    await userEvent.type(screen.getByLabelText(/reference/i), 'CARD-999')
    await userEvent.click(screen.getByRole('button', { name: /record payment/i }))

    await waitFor(() =>
      expect(recordPlatformSubscriptionPayment).toHaveBeenCalledWith('org-1', {
        planCode: 'starter',
        currency: 'JPY',
        months: 1,
        method: 'card',
        reference: 'CARD-999',
        amount: 200_000,
      }),
    )
    expect(await screen.findByText('CARD-999')).toBeInTheDocument()
    expect(screen.getByText('2,000 JPY')).toBeInTheDocument()
    // R9: Payment history table fits compactly (no wide 8-column layout or single-line Period cell)
    const table = screen.getByRole('table')
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent)
    expect(headers).toEqual(['Recorded', 'Plan', 'Amount', 'Method', 'Reference', 'Period', 'Status'])
    const periodCell = table.querySelector('tbody tr td:nth-child(6)')
    expect(periodCell?.className).not.toContain('whitespace-nowrap')
  })

  it('shows both trial end and paid-until dates and displays PLAN_CHANGE_NOT_ALLOWED refusal with date', async () => {
    vi.mocked(getPlatformOrganization).mockResolvedValue({
      id: 'org-2',
      name: 'Prepaid Studio',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'America/New_York',
      industry: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      status: 'active',
      memberCount: 1,
      ownerName: 'Alex',
      ownerEmail: 'alex@prepaid.test',
      planCode: 'business',
      subscriptionState: 'trialing',
      trialEndsAt: '2027-01-20T00:00:00.000Z',
      paidUntil: '2027-03-20T00:00:00.000Z',
      suspendedReason: null,
      suspendedAt: null,
      members: [],
      subscriptionPayments: [],
    })
    vi.mocked(recordPlatformSubscriptionPayment).mockRejectedValue(
      new PlatformApiError('Plan change not allowed', 409, {
        code: 'PLAN_CHANGE_NOT_ALLOWED',
        currentPlan: 'starter',
        paidUntil: '2027-03-20T00:00:00.000Z',
      }),
    )

    renderPlatform(['/platform/organizations/org-2'])

    expect(await screen.findByText(/trial ends/i)).toBeInTheDocument()
    expect(screen.getByText(/paid until/i)).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText(/^plan$/i), 'business')
    await userEvent.selectOptions(screen.getByLabelText(/^currency$/i), 'USD')
    await userEvent.type(screen.getByLabelText(/amount/i), '25.00')
    await userEvent.type(screen.getByLabelText(/reference/i), 'REF-CHANGE')
    await userEvent.click(screen.getByRole('button', { name: /record payment/i }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/plan changes are only allowed at renewal/i)
    expect(alert).toHaveTextContent(/starter/i)
    expect(alert).toHaveTextContent(/2027/)
  })

  it('marks cancelled payments with reason and offers Cancel payment with confirmation only on the latest active payment', async () => {
    const latestActive = {
      id: 'pay-latest',
      organizationId: 'org-3',
      planCode: 'starter' as const,
      currency: 'USD' as const,
      amount: 1500,
      months: 1,
      method: 'bank_transfer' as const,
      reference: 'WIRE-LATEST',
      periodStart: '2026-12-20T00:00:00.000Z',
      periodEnd: '2027-01-20T00:00:00.000Z',
      recordedByPlatformUserId: 'p-1',
      recordedAt: '2026-12-20T00:00:00.000Z',
      cancelledAt: null,
      cancelledByPlatformUserId: null,
      cancellationReason: null,
    }
    const olderActive = {
      ...latestActive,
      id: 'pay-older',
      reference: 'WIRE-OLDER',
      recordedAt: '2026-11-20T00:00:00.000Z',
    }
    const alreadyCancelled = {
      ...latestActive,
      id: 'pay-cancelled',
      reference: 'WIRE-BAD',
      recordedAt: '2026-12-25T00:00:00.000Z',
      cancelledAt: '2026-12-26T00:00:00.000Z',
      cancelledByPlatformUserId: 'p-1',
      cancellationReason: 'Wrong customer account',
    }

    const baseOrg = {
      id: 'org-3',
      name: 'Global Ventures',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      status: 'active' as const,
      memberCount: 2,
      ownerName: 'Sam',
      ownerEmail: 'sam@global.test',
      planCode: 'starter' as const,
      subscriptionState: 'active' as const,
      trialEndsAt: null,
      paidUntil: latestActive.periodEnd,
      suspendedReason: null,
      suspendedAt: null,
      members: [],
      subscriptionPayments: [alreadyCancelled, latestActive, olderActive],
    }

    const cancelledLatest = {
      ...latestActive,
      cancelledAt: '2026-12-30T10:00:00.000Z',
      cancelledByPlatformUserId: 'p-1',
      cancellationReason: 'Duplicate entry',
    }

    vi.mocked(getPlatformOrganization).mockResolvedValue(baseOrg)
    vi.mocked(cancelPlatformSubscriptionPayment).mockResolvedValue({
      payment: cancelledLatest,
      organization: {
        ...baseOrg,
        subscriptionPayments: [alreadyCancelled, cancelledLatest, olderActive],
      },
    })

    renderPlatform(['/platform/organizations/org-3'])

    // Cancelled payment shows reason
    expect(await screen.findByText(/Wrong customer account/i)).toBeInTheDocument()

    // Only ONE "Cancel payment" button is rendered (for the latest uncancelled payment)
    const cancelButtons = screen.getAllByRole('button', { name: /cancel payment/i })
    expect(cancelButtons).toHaveLength(1)

    await userEvent.click(cancelButtons[0])
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    // Empty reason is rejected client-side
    await userEvent.click(screen.getByRole('button', { name: /confirm cancellation/i }))
    expect(screen.getByText(/reason must be between 1 and 500 characters/i)).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText(/reason/i), 'Duplicate entry')
    await userEvent.click(screen.getByRole('button', { name: /confirm cancellation/i }))

    await waitFor(() =>
      expect(cancelPlatformSubscriptionPayment).toHaveBeenCalledWith(
        'org-3',
        'pay-latest',
        'Duplicate entry',
      ),
    )
    expect(await screen.findByText(/Duplicate entry/i)).toBeInTheDocument()
  })
})
