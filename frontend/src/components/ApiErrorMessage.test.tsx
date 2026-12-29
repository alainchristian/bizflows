import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ApiError, PLAN_LIMIT_REACHED_CODE } from '../lib/api.ts'
import { ApiErrorMessage } from './ApiErrorMessage.tsx'

describe('ApiErrorMessage (R5)', () => {
  it('renders the limit message and a link to Plan & billing for PLAN_LIMIT_REACHED', () => {
    const error = new ApiError(
      'Your current plan allows up to 10 invoices per month (currently 10). Upgrade your plan on the Plan & billing page.',
      403,
      PLAN_LIMIT_REACHED_CODE,
      { resource: 'invoices', limit: 10, current: 10 },
    )

    render(
      <MemoryRouter>
        <ApiErrorMessage error={error} />
      </MemoryRouter>,
    )

    expect(screen.getByText(/allows up to 10 invoices/i)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /plan & billing/i })
    expect(link).toHaveAttribute('href', '/billing')
  })

  it('renders other API errors without a billing link', () => {
    const error = new ApiError('Something failed', 400)

    render(
      <MemoryRouter>
        <ApiErrorMessage error={error} />
      </MemoryRouter>,
    )

    expect(screen.getByText('Something failed')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /plan & billing/i })).not.toBeInTheDocument()
  })
})
