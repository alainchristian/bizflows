import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { QuotationsPage } from './QuotationsPage.tsx'

vi.mock('../../features/quotations/api.ts', () => ({
  listQuotations: vi.fn(),
}))
vi.mock('../../features/crm/api.ts', () => ({
  listCustomers: vi.fn(),
}))

import { listCustomers } from '../../features/crm/api.ts'
import { listQuotations } from '../../features/quotations/api.ts'

const ORG_ID = 'org-1'

describe('QuotationsPage', () => {
  beforeEach(() => {
    vi.mocked(listQuotations).mockReset()
    vi.mocked(listCustomers).mockReset()
    vi.mocked(listCustomers).mockResolvedValue([
      { id: 'customer-1', name: 'Acme Co', email: null, phone: null, convertedFromLeadId: null, createdAt: '' },
    ])
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
  })

  it('lists quotations with their number, customer, status, and total', async () => {
    vi.mocked(listQuotations).mockResolvedValue([
      {
        id: 'quotation-1',
        number: 1,
        customerId: 'customer-1',
        status: 'sent',
        currencyCode: 'USD',
        subtotalAmount: 10000,
        taxTotalAmount: 1000,
        totalAmount: 11000,
        validUntil: null,
        notes: null,
        pdfStorageKey: 'key',
        sentAt: null,
        respondedAt: null,
        createdAt: '',
      },
    ])

    renderWithProviders(<QuotationsPage />)

    expect(await screen.findByText('Q-0001')).toBeInTheDocument()
    expect(screen.getByText('Acme Co')).toBeInTheDocument()
    expect(screen.getAllByText('Issued').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('110.00 USD').length).toBeGreaterThanOrEqual(1)
  })

  it('shows an empty state with no quotations', async () => {
    vi.mocked(listQuotations).mockResolvedValue([])

    renderWithProviders(<QuotationsPage />)

    expect(await screen.findByText('No quotations yet.')).toBeInTheDocument()
  })

  it('shows an error banner with Retry and hides zeros and empty-list text on failure (T3)', async () => {
    vi.mocked(listQuotations)
      .mockRejectedValueOnce(new ApiError('Failed to fetch quotations', 500))
      .mockResolvedValueOnce([])

    renderWithProviders(<QuotationsPage />)

    expect(await screen.findByText(/Could not load quotations/)).toBeInTheDocument()
    expect(screen.queryByText('No quotations yet.')).not.toBeInTheDocument()
    expect(screen.queryByText('0.00')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No quotations yet.')).toBeInTheDocument()
  })
})
