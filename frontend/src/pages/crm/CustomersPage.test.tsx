import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { CustomersPage } from './CustomersPage.tsx'

vi.mock('../../features/crm/api.ts', () => ({
  listCustomers: vi.fn(),
}))

import { listCustomers } from '../../features/crm/api.ts'

const ORG_ID = 'org-1'

describe('CustomersPage', () => {
  beforeEach(() => {
    vi.mocked(listCustomers).mockReset()
    useOrganizationStore.setState({ currentOrganizationId: ORG_ID })
  })

  it('lists customers when loaded', async () => {
    vi.mocked(listCustomers).mockResolvedValue([
      {
        id: 'customer-1',
        name: 'Acme Co',
        email: 'billing@acme.test',
        phone: null,
        convertedFromLeadId: null,
        createdAt: '',
      },
    ])

    renderWithProviders(<CustomersPage />)

    expect(await screen.findByText('Acme Co')).toBeInTheDocument()
    expect(screen.getByText('billing@acme.test')).toBeInTheDocument()
  })

  it('shows an error banner with Retry and hides empty-list text on failure (T3)', async () => {
    vi.mocked(listCustomers)
      .mockRejectedValueOnce(new ApiError('Failed to fetch customers', 503))
      .mockResolvedValueOnce([])

    renderWithProviders(<CustomersPage />)

    expect(await screen.findByText(/Could not load customers/)).toBeInTheDocument()
    expect(screen.queryByText('No customers yet.')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No customers yet.')).toBeInTheDocument()
  })
})
