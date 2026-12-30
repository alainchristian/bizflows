import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'
import { PlatformAuditLogsPage } from './PlatformAuditLogsPage.tsx'
import { PlatformLayout } from './PlatformLayout.tsx'
import { PlatformLoginPage } from './PlatformLoginPage.tsx'
import { PlatformOverviewPage } from './PlatformOverviewPage.tsx'
import { RequirePlatformAuth } from './RequirePlatformAuth.tsx'
import { PlatformApiError } from './api.ts'
import { usePlatformAuthStore } from './auth-store.ts'

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<typeof import('./api.ts')>('./api.ts')
  return {
    ...actual,
    platformLogin: vi.fn(),
    getPlatformMe: vi.fn(),
    getPlatformOverview: vi.fn(),
    listPlatformAuditLogs: vi.fn(),
    listPlatformOrganizations: vi.fn(),
  }
})

import {
  getPlatformMe,
  getPlatformOverview,
  listPlatformAuditLogs,
  listPlatformOrganizations,
  platformLogin,
} from './api.ts'

function renderPlatformApp(initialEntries: string[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/platform/login" element={<PlatformLoginPage />} />
            <Route path="/platform" element={<RequirePlatformAuth />}>
              <Route element={<PlatformLayout />}>
                <Route index element={<PlatformOverviewPage />} />
                <Route path="audit-logs" element={<PlatformAuditLogsPage />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('Platform shell (T4)', () => {
  beforeEach(() => {
    vi.mocked(platformLogin).mockReset()
    vi.mocked(getPlatformMe).mockReset()
    vi.mocked(getPlatformOverview).mockReset()
    vi.mocked(listPlatformAuditLogs).mockReset()
    vi.mocked(listPlatformOrganizations).mockReset()
    vi.mocked(getPlatformOverview).mockResolvedValue({
      businesses: {
        total: 5,
        suspended: 1,
        bySubscriptionState: { trialing: 2, active: 1, free: 1, expired: 1 },
        byPlan: { free: 2, starter: 1, business: 2 },
      },
      revenueLast12MonthsUtc: {
        currencies: [],
        months: [],
      },
      expiringNext14Days: [],
    })
    usePlatformAuthStore.getState().clearAuth()
    useAuthStore.getState().clearAuth()
    useOrganizationStore.getState().clearCurrentOrganizationId()
    sessionStorage.clear()
    localStorage.clear()
  })

  it('redirects signed-out visitors from /platform to /platform/login', async () => {
    renderPlatformApp(['/platform'])

    expect(
      await screen.findByText(/sign in with your platform administrator credentials/i),
    ).toBeInTheDocument()
  })

  it('signs in, lands on /platform overview, and leaves tenant auth store completely untouched', async () => {
    // Pre-populate tenant auth in localStorage
    useAuthStore.getState().setAuth({
      accessToken: 'tenant-access',
      refreshToken: 'tenant-refresh',
      user: { id: 't-1', email: 'tenant@acme.com', fullName: 'Tenant Alice' },
    })
    useOrganizationStore.getState().setCurrentOrganizationId('org-123')

    const platformUser = {
      id: 'p-1',
      email: 'owner@bizflow.example',
      fullName: 'Platform Owner',
      role: 'owner',
      lastLoginAt: '2026-12-29T10:00:00.000Z',
    }
    vi.mocked(platformLogin).mockResolvedValue({
      accessToken: 'platform-jwt',
      user: platformUser,
    })
    vi.mocked(getPlatformMe).mockResolvedValue(platformUser)

    renderPlatformApp(['/platform/login'])

    await userEvent.type(screen.getByLabelText(/email/i), 'owner@bizflow.example')
    await userEvent.type(screen.getByLabelText(/password/i), 'SuperSecretPassword!12')
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByText(/signed in as platform owner/i)).toBeInTheDocument()
    expect(await screen.findByText('Total Businesses')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(screen.getByText('Suspended Businesses')).toBeInTheDocument()

    // Platform session lives in sessionStorage; tenant session stays untouched
    expect(usePlatformAuthStore.getState().accessToken).toBe('platform-jwt')
    expect(sessionStorage.getItem('bizflow-platform-auth')).toContain('platform-jwt')
    expect(localStorage.getItem('bizflow-platform-auth')).toBeNull()
    expect(useAuthStore.getState().accessToken).toBe('tenant-access')
    expect(useOrganizationStore.getState().currentOrganizationId).toBe('org-123')

    // Signing out of platform must NOT clear tenant session
    await userEvent.click(screen.getByRole('button', { name: /sign out/i }))
    await waitFor(() =>
      expect(
        screen.getByText(/sign in with your platform administrator credentials/i),
      ).toBeInTheDocument(),
    )
    expect(usePlatformAuthStore.getState().accessToken).toBeNull()
    expect(useAuthStore.getState().accessToken).toBe('tenant-access')
    expect(useOrganizationStore.getState().currentOrganizationId).toBe('org-123')
  })

  it('renders audit logs and recovers from an error via Retry', async () => {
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

    vi.mocked(listPlatformAuditLogs)
      .mockRejectedValueOnce(new PlatformApiError('Database temporarily unavailable', 503))
      .mockResolvedValueOnce({
        data: [
          {
            id: 'log-1',
            actorPlatformUserId: 'p-1',
            action: 'platform.login_succeeded',
            entityType: 'platform_user',
            entityId: 'p-1',
            metadata: { email: 'owner@bizflow.example' },
            ip: '127.0.0.1',
            createdAt: '2026-12-29T12:00:00.000Z',
          },
        ],
        pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
      })

    renderPlatformApp(['/platform/audit-logs'])

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /database temporarily unavailable/i,
    )

    await userEvent.click(screen.getByRole('button', { name: /retry/i }))

    expect(await screen.findByText('platform.login_succeeded')).toBeInTheDocument()
    expect(within(screen.getByRole('table')).getByText('owner@bizflow.example')).toBeInTheDocument()
  })
})
