import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OrgSwitcher } from '../../components/OrgSwitcher.tsx'
import { ApiError, EMAIL_NOT_VERIFIED_CODE } from '../../lib/api.ts'
import { useAuthStore } from '../../stores/auth-store.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { InvitationAcceptPage } from './InvitationAcceptPage.tsx'

vi.mock('../../features/team/api.ts', () => ({
  acceptInvitation: vi.fn(),
}))

vi.mock('../../features/organizations/api.ts', () => ({
  listMyOrganizations: vi.fn(),
}))

vi.mock('../../features/auth/api.ts', () => ({
  resendVerificationRequest: vi.fn(),
}))

import { resendVerificationRequest } from '../../features/auth/api.ts'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { acceptInvitation } from '../../features/team/api.ts'

describe('InvitationAcceptPage (A2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.getState().setAuth({
      accessToken: 'jwt-token',
      refreshToken: 'refresh-token',
      user: { id: 'user-1', email: 'jane@acme.test', fullName: 'Jane Doe' },
    })
  })

  it('selects the newly joined organization and keeps it selected even when an older list was cached', async () => {
    const org1 = {
      id: 'org-1',
      name: 'Existing Org',
      countryCode: 'US',
      baseCurrency: 'USD',
      role: 'owner' as const,
    }
    const org2 = {
      id: 'org-2',
      name: 'Invited Org',
      countryCode: 'RW',
      baseCurrency: 'RWF',
      role: 'admin' as const,
    }

    useOrganizationStore.setState({ currentOrganizationId: 'org-1' })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    // Pre-populate cached business list with only org-1
    queryClient.setQueryData(['organizations'], [org1])

    vi.mocked(acceptInvitation).mockResolvedValue({
      id: 'mem-2',
      organizationId: 'org-2',
      role: 'admin',
    })
    vi.mocked(listMyOrganizations).mockResolvedValue([org1, org2])

    render(
      <Theme>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/invitations/inv-123/accept']}>
            <Routes>
              <Route path="/invitations/:id/accept" element={<InvitationAcceptPage />} />
              <Route
                path="/account"
                element={
                  <div>
                    <OrgSwitcher />
                    <span>Account Page</span>
                  </div>
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </Theme>,
    )

    await userEvent.click(screen.getByRole('button', { name: /accept invitation/i }))

    expect(await screen.findByText('Account Page')).toBeInTheDocument()
    await waitFor(() => {
      expect(useOrganizationStore.getState().currentOrganizationId).toBe('org-2')
    })
    expect(await screen.findByText('Invited Org')).toBeInTheDocument()
  })

  it('F3: shows a Resend verification email button and instructions to reopen the invitation when EMAIL_NOT_VERIFIED is returned', async () => {
    vi.mocked(acceptInvitation).mockRejectedValueOnce(
      new ApiError('Please verify your email address', 403, EMAIL_NOT_VERIFIED_CODE),
    )
    vi.mocked(resendVerificationRequest).mockResolvedValueOnce({
      message: 'Verification email sent.',
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })

    render(
      <Theme>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/invitations/inv-123/accept']}>
            <Routes>
              <Route path="/invitations/:id/accept" element={<InvitationAcceptPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </Theme>,
    )

    await userEvent.click(screen.getByRole('button', { name: /accept invitation/i }))

    expect(
      await screen.findByText(/reopen this invitation link after verifying/i),
    ).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /resend verification email/i }))
    expect(await screen.findByText(/Verification email sent\./i)).toBeInTheDocument()
    expect(resendVerificationRequest).toHaveBeenCalledTimes(1)
  })
})
