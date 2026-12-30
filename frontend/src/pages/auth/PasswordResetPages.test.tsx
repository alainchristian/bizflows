import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { ForgotPasswordPage } from './ForgotPasswordPage.tsx'
import { ResetPasswordPage } from './ResetPasswordPage.tsx'

vi.mock('../../features/auth/api.ts', () => ({
  forgotPasswordRequest: vi.fn(),
  resetPasswordRequest: vi.fn(),
}))

import { forgotPasswordRequest, resetPasswordRequest } from '../../features/auth/api.ts'

function renderRoute(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/login" element={<div>Login Screen</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('Password reset pages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('submits forgot-password request and displays the generic confirmation', async () => {
    vi.mocked(forgotPasswordRequest).mockResolvedValue({
      message: 'If an account with that email exists, a password reset link has been sent.',
    })

    renderRoute('/forgot-password')

    await userEvent.type(screen.getByLabelText('Email'), 'jane@acme.test')
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))

    expect(
      await screen.findByText(/If an account with that email exists/i),
    ).toBeInTheDocument()
    expect(forgotPasswordRequest).toHaveBeenCalledWith(
      { email: 'jane@acme.test' },
      expect.anything(),
    )
  })

  it('reads token from URL hash on reset-password page, validates min length, and resets password', async () => {
    vi.mocked(resetPasswordRequest).mockResolvedValue({
      message: 'Your password has been reset. You can now log in.',
    })

    renderRoute('/reset-password#secret-token-123')

    await userEvent.type(screen.getByLabelText('New password'), 'short')
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'short')
    await userEvent.click(screen.getByRole('button', { name: 'Reset password' }))
    expect(await screen.findByText(/Password must be at least 8 characters/i)).toBeInTheDocument()
    expect(resetPasswordRequest).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText('New password'))
    await userEvent.clear(screen.getByLabelText('Confirm new password'))
    await userEvent.type(screen.getByLabelText('New password'), 'NewStrongPass123!')
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'NewStrongPass123!')
    await userEvent.click(screen.getByRole('button', { name: 'Reset password' }))

    expect(await screen.findByText(/Your password has been reset/i)).toBeInTheDocument()
    expect(resetPasswordRequest).toHaveBeenCalledWith(
      { token: 'secret-token-123', password: 'NewStrongPass123!' },
      expect.anything(),
    )
  })

  it('shows server error on invalid or expired reset token', async () => {
    vi.mocked(resetPasswordRequest).mockRejectedValueOnce(
      new ApiError('Invalid or expired password reset link', 400),
    )

    renderRoute('/reset-password#bad-token')

    await userEvent.type(screen.getByLabelText('New password'), 'NewStrongPass123!')
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'NewStrongPass123!')
    await userEvent.click(screen.getByRole('button', { name: 'Reset password' }))

    expect(await screen.findByText(/Invalid or expired password reset link/i)).toBeInTheDocument()
  })
})
