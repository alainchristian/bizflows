import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlatformLayout } from './PlatformLayout.tsx'
import { PlatformOrganizationDetailPage } from './PlatformOrganizationDetailPage.tsx'
import { PlatformOrganizationsPage } from './PlatformOrganizationsPage.tsx'
import { RequirePlatformAuth } from './RequirePlatformAuth.tsx'
import { PlatformApiError } from './api.ts'
import { usePlatformAuthStore } from './auth-store.ts'

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<typeof import('./api.ts')>('./api.ts')
  return {
    ...actual,
    listPlatformOrganizations: vi.fn(),
    getPlatformOrganization: vi.fn(),
    suspendPlatformOrganization: vi.fn(),
    reactivatePlatformOrganization: vi.fn(),
  }
})

import {
  getPlatformOrganization,
  listPlatformOrganizations,
  reactivatePlatformOrganization,
  suspendPlatformOrganization,
} from './api.ts'

function renderPlatformOrgs(initialEntries: string[]) {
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
                <Route path="organizations" element={<PlatformOrganizationsPage />} />
                <Route path="organizations/:id" element={<PlatformOrganizationDetailPage />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

const activeOrg = {
  id: 'org-1',
  name: 'Acme Studio',
  countryCode: 'US',
  baseCurrency: 'USD',
  timezone: 'UTC',
  industry: 'Design',
  createdAt: '2026-01-10T10:00:00.000Z',
  status: 'active' as const,
  memberCount: 2,
  ownerName: 'Jane Doe',
  ownerEmail: 'jane@acme.test',
  planCode: 'business' as const,
  subscriptionState: 'trialing' as const,
  trialEndsAt: '2026-02-09T10:00:00.000Z',
  paidUntil: null,
  suspendedReason: null,
  suspendedAt: null,
  members: [
    {
      userId: 'u-1',
      fullName: 'Jane Doe',
      email: 'jane@acme.test',
      role: 'owner',
      createdAt: '2026-01-10T10:00:00.000Z',
    },
  ],
  subscriptionPayments: [],
}

describe('Platform Businesses UI (T4)', () => {
  beforeEach(() => {
    vi.mocked(listPlatformOrganizations).mockReset()
    vi.mocked(getPlatformOrganization).mockReset()
    vi.mocked(suspendPlatformOrganization).mockReset()
    vi.mocked(reactivatePlatformOrganization).mockReset()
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

  it('lists businesses, filters by status, and recovers from errors with Retry', async () => {
    vi.mocked(listPlatformOrganizations)
      .mockRejectedValueOnce(new PlatformApiError('Service unavailable', 503))
      .mockResolvedValueOnce({
        data: [activeOrg],
        pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
        summary: { totalOrganizations: 1, suspendedOrganizations: 0 },
      })
      .mockResolvedValueOnce({
        data: [],
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
        summary: { totalOrganizations: 1, suspendedOrganizations: 0 },
      })

    renderPlatformOrgs(['/platform/organizations'])

    expect(await screen.findByRole('alert')).toHaveTextContent(/service unavailable/i)
    await userEvent.click(screen.getByRole('button', { name: /retry/i }))

    expect(await screen.findByText('Acme Studio')).toBeInTheDocument()
    expect(screen.getByText('jane@acme.test')).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText(/filter by status/i), 'suspended')
    expect(
      await screen.findByText(/no businesses match the current filters/i),
    ).toBeInTheDocument()
  })

  it('requires a reason to suspend and confirms reactivation', async () => {
    const suspendedOrg = {
      ...activeOrg,
      status: 'suspended' as const,
      suspendedReason: 'Policy violation review',
      suspendedAt: '2026-12-29T12:00:00.000Z',
    }

    vi.mocked(getPlatformOrganization).mockResolvedValue(activeOrg)
    vi.mocked(suspendPlatformOrganization).mockResolvedValue(suspendedOrg)
    vi.mocked(reactivatePlatformOrganization).mockResolvedValue(activeOrg)

    renderPlatformOrgs(['/platform/organizations/org-1'])

    expect(await screen.findByRole('heading', { name: 'Acme Studio' })).toBeInTheDocument()

    // Open suspend dialog and submit without reason -> validation error
    await userEvent.click(screen.getByRole('button', { name: /suspend business/i }))
    await userEvent.click(screen.getByRole('button', { name: /confirm suspension/i }))
    expect(
      await screen.findByText(/reason must be between 3 and 500 characters/i),
    ).toBeInTheDocument()
    expect(suspendPlatformOrganization).not.toHaveBeenCalled()

    // Provide a valid reason and submit
    await userEvent.type(screen.getByLabelText(/reason/i), 'Policy violation review')
    await userEvent.click(screen.getByRole('button', { name: /confirm suspension/i }))

    await waitFor(() =>
      expect(suspendPlatformOrganization).toHaveBeenCalledWith(
        'org-1',
        'Policy violation review',
      ),
    )
    expect(await screen.findByText('Policy violation review')).toBeInTheDocument()

    // Reactivate with confirmation
    await userEvent.click(screen.getByRole('button', { name: /reactivate business/i }))
    await userEvent.click(screen.getByRole('button', { name: /confirm reactivation/i }))

    await waitFor(() => expect(reactivatePlatformOrganization).toHaveBeenCalledWith('org-1'))
    expect(
      await screen.findByRole('button', { name: /suspend business/i }),
    ).toBeInTheDocument()
  })
})
