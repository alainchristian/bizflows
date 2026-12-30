import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OrgSwitcher } from '../../components/OrgSwitcher.tsx'
import { COUNTRY_OPTIONS, CURRENCY_OPTIONS } from '../../features/organizations/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { renderWithProviders } from '../../test-utils.tsx'
import { CreateOrganizationPage } from './CreateOrganizationPage.tsx'

const navigateMock = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>(
    'react-router-dom',
  )
  return { ...actual, useNavigate: () => navigateMock }
})

vi.mock('../../features/organizations/api.ts', () => ({
  createOrganization: vi.fn(),
  listMyOrganizations: vi.fn(),
  getCanCreateOrganization: vi.fn().mockResolvedValue({ canCreate: true, reason: null }),
}))

import { createOrganization, listMyOrganizations } from '../../features/organizations/api.ts'

async function pickCountryAndCurrency(
  container: HTMLElement,
  country = 'US',
  currency = 'USD',
) {
  const [countrySelect, currencySelect] = container.querySelectorAll('select')
  await userEvent.selectOptions(countrySelect, country)
  await userEvent.selectOptions(currencySelect, currency)
}

describe('CreateOrganizationPage', () => {
  beforeEach(() => {
    navigateMock.mockClear()
    vi.mocked(createOrganization).mockReset()
    vi.mocked(listMyOrganizations).mockReset()
    useOrganizationStore.setState({ currentOrganizationId: null })
  })

  it('lists worldwide ISO 3166 countries and ISO 4217 currencies (<=2 decimals) and preselects nothing (E1)', () => {
    expect(COUNTRY_OPTIONS.length).toBeGreaterThan(200)
    expect(CURRENCY_OPTIONS.length).toBeGreaterThan(140)
    for (const code of ['US', 'GB', 'JP', 'BR', 'RW', 'KE', 'DE', 'AU']) {
      expect(COUNTRY_OPTIONS.some((c) => c.code === code)).toBe(true)
    }
    for (const code of ['USD', 'EUR', 'JPY', 'BRL', 'RWF', 'KES', 'GBP']) {
      expect(CURRENCY_OPTIONS.some((c) => c.code === code)).toBe(true)
    }
    // >2-decimal currencies are excluded
    for (const code of ['BHD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']) {
      expect(CURRENCY_OPTIONS.some((c) => c.code === code)).toBe(false)
    }
  })

  it('shows a validation error for an empty submission', async () => {
    renderWithProviders(<CreateOrganizationPage />)

    await userEvent.click(screen.getByRole('button', { name: /create organization/i }))

    expect(
      await screen.findByText('Organization name is required'),
    ).toBeInTheDocument()
    expect(screen.getByText('Select a valid country')).toBeInTheDocument()
    expect(screen.getByText('Select a supported currency')).toBeInTheDocument()
    expect(createOrganization).not.toHaveBeenCalled()
  })

  it('stores the new organization as current and navigates on success', async () => {
    vi.mocked(createOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Consulting',
      countryCode: 'US',
      baseCurrency: 'USD',
      role: 'owner',
    })

    const { container } = renderWithProviders(<CreateOrganizationPage />)

    await userEvent.type(screen.getByLabelText(/organization name/i), 'Acme Consulting')
    await pickCountryAndCurrency(container)

    await userEvent.click(screen.getByRole('button', { name: /create organization/i }))

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/account'))
    expect(useOrganizationStore.getState().currentOrganizationId).toBe('org-1')
    expect(vi.mocked(createOrganization).mock.calls[0][0]).toMatchObject({
      name: 'Acme Consulting',
      countryCode: 'US',
      baseCurrency: 'USD',
    })
    expect(typeof vi.mocked(createOrganization).mock.calls[0][0].timezone).toBe('string')
  })

  it('A1 & A2: keeps the newly created second RWF business selected when a business list is already cached with OrgSwitcher mounted', async () => {
    const org1 = {
      id: 'org-1',
      name: 'First Business',
      countryCode: 'US',
      baseCurrency: 'USD',
      role: 'owner' as const,
    }
    const org2 = {
      id: 'org-2',
      name: 'Kigali Coffee Ltd',
      countryCode: 'RW',
      baseCurrency: 'RWF',
      role: 'owner' as const,
    }

    useOrganizationStore.setState({ currentOrganizationId: 'org-1' })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    // Pre-populate cache with the existing business list
    queryClient.setQueryData(['organizations'], [org1])

    // Subsequent refetch returns both organizations (with a small delay to expose any stale-cache race)
    vi.mocked(listMyOrganizations).mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([org1, org2]), 20)),
    )
    vi.mocked(createOrganization).mockResolvedValue(org2)

    const { container } = render(
      <Theme>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <OrgSwitcher />
            <CreateOrganizationPage />
          </MemoryRouter>
        </QueryClientProvider>
      </Theme>,
    )

    await userEvent.type(screen.getByLabelText(/organization name/i), 'Kigali Coffee Ltd')
    // Select the form's country/currency selects (skipping OrgSwitcher's select)
    const selects = container.querySelectorAll('form select')
    await userEvent.selectOptions(selects[0], 'RW')
    await userEvent.selectOptions(selects[1], 'RWF')

    await userEvent.click(screen.getByRole('button', { name: /create organization/i }))

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/account'))
    expect(useOrganizationStore.getState().currentOrganizationId).toBe('org-2')
  })

  it('shows the server error message on failure', async () => {
    vi.mocked(createOrganization).mockRejectedValue(
      new ApiError('Something went wrong', 500),
    )

    const { container } = renderWithProviders(<CreateOrganizationPage />)

    await userEvent.type(screen.getByLabelText(/organization name/i), 'Acme Consulting')
    await pickCountryAndCurrency(container)

    await userEvent.click(screen.getByRole('button', { name: /create organization/i }))

    expect(await screen.findByText('Something went wrong')).toBeInTheDocument()
  })
})
