import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { CustomersPage } from './CustomersPage.tsx'

vi.mock('../../features/crm/api.ts', () => ({
  listCustomers: vi.fn(),
  createCustomer: vi.fn(),
}))
vi.mock('../../features/organizations/api.ts', () => ({
  getCurrentOrganization: vi.fn(),
}))

import { createCustomer, listCustomers } from '../../features/crm/api.ts'
import { getCurrentOrganization } from '../../features/organizations/api.ts'

const ORG_ID = 'org-1'

describe('CustomersPage', () => {
  beforeEach(() => {
    vi.mocked(listCustomers).mockReset()
    vi.mocked(createCustomer).mockReset()
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: ORG_ID,
      name: 'Demo',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      status: 'active',
      settings: {
        id: 's-1',
        organizationId: ORG_ID,
        dateFormat: 'YYYY-MM-DD',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 1,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })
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

  it('Part B: creates a customer, shows field validation errors, and disables New customer when suspended', async () => {
    vi.mocked(listCustomers).mockResolvedValue([])
    vi.mocked(createCustomer).mockResolvedValue({
      id: 'cust-new',
      name: 'Direct Co',
      email: 'billing@direct.test',
      phone: '+1 555 0100',
      convertedFromLeadId: null,
      createdAt: '',
    })

    renderWithProviders(<CustomersPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'New customer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await screen.findByText('Name is required')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText(/^Name/i), 'Direct Co')
    await userEvent.type(screen.getByLabelText(/^Email/i), 'bad-email')
    await userEvent.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument()

    await userEvent.clear(screen.getByLabelText(/^Email/i))
    await userEvent.type(screen.getByLabelText(/^Email/i), 'billing@direct.test')
    await userEvent.type(screen.getByLabelText(/^Phone/i), '+1 555 0100')
    await userEvent.click(screen.getByRole('button', { name: 'Create customer' }))

    await waitFor(() =>
      expect(createCustomer).toHaveBeenCalledWith({
        name: 'Direct Co',
        email: 'billing@direct.test',
        phone: '+1 555 0100',
      }),
    )

    // Suspended business disables New customer
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: ORG_ID,
      name: 'Demo',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      status: 'suspended',
      settings: {
        id: 's-1',
        organizationId: ORG_ID,
        dateFormat: 'YYYY-MM-DD',
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 1,
        taxInclusivePricing: false,
        logoUrl: null,
      },
    })
    renderWithProviders(<CustomersPage />)
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'New customer' }).at(-1)).toBeDisabled(),
    )
  })
})
