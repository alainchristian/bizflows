import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { LeadsPage } from './LeadsPage.tsx'

vi.mock('../../features/crm/api.ts', () => ({
  listLeads: vi.fn(),
  createLead: vi.fn(),
  updateLead: vi.fn(),
  convertLead: vi.fn(),
}))
vi.mock('../../features/organizations/api.ts', () => ({
  getCurrentOrganization: vi.fn().mockResolvedValue({ id: 'org-1', status: 'active' }),
  listMyOrganizations: vi.fn(),
}))

import { convertLead, createLead, listLeads, updateLead } from '../../features/crm/api.ts'
import { getCurrentOrganization, listMyOrganizations } from '../../features/organizations/api.ts'

const ORG_ID = 'org-1'

const leads = [
  {
    id: 'lead-1',
    fullName: 'Jane Prospect',
    companyName: 'Acme Co',
    email: 'jane@acme.test',
    phone: null,
    source: 'referral',
    status: 'new' as const,
    convertedCustomerId: null,
    createdAt: new Date().toISOString(),
  },
]

function mockOrganizations(role: 'owner' | 'admin' | 'member') {
  vi.mocked(listMyOrganizations).mockResolvedValue([
    { id: ORG_ID, name: 'Acme Consulting', countryCode: 'US', baseCurrency: 'USD', role },
  ])
}

describe('LeadsPage', () => {
  beforeEach(() => {
    vi.mocked(listLeads).mockReset()
    vi.mocked(createLead).mockReset()
    vi.mocked(updateLead).mockReset()
    vi.mocked(convertLead).mockReset()
    vi.mocked(listMyOrganizations).mockReset()
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: ORG_ID,
      name: 'Acme Consulting',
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

  it('lists leads and hides the Convert action from a member', async () => {
    mockOrganizations('member')
    vi.mocked(listLeads).mockResolvedValue(leads)

    renderWithProviders(<LeadsPage />)

    expect(await screen.findByText('Jane Prospect')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Convert' })).not.toBeInTheDocument()
  })

  it('shows the Convert action to an owner and converts the lead', async () => {
    mockOrganizations('owner')
    vi.mocked(listLeads).mockResolvedValue(leads)
    vi.mocked(convertLead).mockResolvedValue({
      id: 'customer-1',
      name: 'Acme Co',
      email: 'jane@acme.test',
      phone: null,
      convertedFromLeadId: 'lead-1',
      createdAt: new Date().toISOString(),
    })

    renderWithProviders(<LeadsPage />)

    const convertButton = await screen.findByRole('button', { name: 'Convert' })
    await userEvent.click(convertButton)

    await waitFor(() => expect(convertLead).toHaveBeenCalled())
    expect(vi.mocked(convertLead).mock.calls[0][0]).toBe('lead-1')
  })

  it('submits the new-lead form', async () => {
    mockOrganizations('owner')
    vi.mocked(listLeads).mockResolvedValue([])
    vi.mocked(createLead).mockResolvedValue({ ...leads[0], id: 'lead-2' })

    renderWithProviders(<LeadsPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'New lead' }))
    await userEvent.type(screen.getByLabelText('Full name'), 'New Prospect')
    await userEvent.click(screen.getByRole('button', { name: 'Create lead' }))

    await waitFor(() => expect(createLead).toHaveBeenCalled())
    expect(vi.mocked(createLead).mock.calls[0][0]).toMatchObject({ fullName: 'New Prospect' })
  })

  it('Part C: edits a non-converted lead, clears optional fields, hides Edit on converted leads, and disables Edit when suspended', async () => {
    mockOrganizations('owner')
    vi.mocked(listLeads).mockResolvedValue([
      leads[0],
      {
        id: 'lead-converted',
        fullName: 'Already Converted',
        companyName: 'Converted Co',
        email: 'conv@acme.test',
        phone: null,
        source: 'website',
        status: 'converted',
        convertedCustomerId: 'cust-99',
        createdAt: new Date().toISOString(),
      },
    ])
    vi.mocked(updateLead).mockResolvedValue({
      ...leads[0],
      fullName: 'Jane Corrected',
      companyName: null,
      email: null,
      source: null,
    })

    renderWithProviders(<LeadsPage />)

    // Only 1 Edit button (for the non-converted lead; converted lead only shows View customer)
    const editButtons = await screen.findAllByRole('button', { name: 'Edit' })
    expect(editButtons).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'View customer' })).toBeInTheDocument()

    await userEvent.click(editButtons[0])

    const nameInput = await screen.findByLabelText(/^Full name/i)
    await userEvent.clear(nameInput)
    await userEvent.type(nameInput, 'Jane Corrected')
    await userEvent.clear(screen.getByLabelText(/^Company/i))
    await userEvent.clear(screen.getByLabelText(/^Email/i))
    await userEvent.clear(screen.getByLabelText(/^Source/i))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(updateLead).toHaveBeenCalledWith('lead-1', {
        fullName: 'Jane Corrected',
        companyName: null,
        email: null,
        phone: null,
        source: null,
      }),
    )

    // Suspended business disables Edit
    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: ORG_ID,
      name: 'Acme Consulting',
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
    renderWithProviders(<LeadsPage />)
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Edit' }).at(-1)).toBeDisabled(),
    )
  })
})
