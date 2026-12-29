import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { useAuthStore } from '../../stores/auth-store.ts'
import { VerifyEmailPage } from './VerifyEmailPage.tsx'

vi.mock('../../features/auth/api.ts', () => ({
  verifyEmailRequest: vi.fn(),
}))

import { verifyEmailRequest } from '../../features/auth/api.ts'

function renderVerify(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/login" element={<div>Login</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('VerifyEmailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.getState().clearAuth()
  })

  it('verifies token from URL hash and displays confirmation', async () => {
    vi.mocked(verifyEmailRequest).mockResolvedValue({
      message: 'Your email address has been verified.',
    })

    renderVerify('/verify-email#verify-token-xyz')

    expect(
      await screen.findByText(/Your email address has been verified\./i),
    ).toBeInTheDocument()
    expect(verifyEmailRequest).toHaveBeenCalledWith(
      { token: 'verify-token-xyz' },
      expect.anything(),
    )
  })

  it('displays server error for invalid or expired verification links', async () => {
    vi.mocked(verifyEmailRequest).mockRejectedValueOnce(
      new ApiError('Invalid or expired email verification link', 400),
    )

    renderVerify('/verify-email#expired-token')

    expect(
      await screen.findByText(/Invalid or expired email verification link/i),
    ).toBeInTheDocument()
  })
})
