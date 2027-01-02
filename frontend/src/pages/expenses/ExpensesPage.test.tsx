import { Theme } from '@radix-ui/themes'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as expensesApi from '../../features/expenses/api.ts'
import * as orgsApi from '../../features/organizations/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { ExpensesPage } from './ExpensesPage.tsx'

vi.mock('../../features/expenses/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../../features/expenses/api.ts')>(
    '../../features/expenses/api.ts',
  )
  return {
    ...actual,
    listExpenseCategories: vi.fn(),
    listExpenses: vi.fn(),
    createExpense: vi.fn(),
    updateExpense: vi.fn(),
    voidExpense: vi.fn(),
    createExpenseCategory: vi.fn(),
    updateExpenseCategory: vi.fn(),
  }
})

vi.mock('../../features/organizations/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../../features/organizations/api.ts')>(
    '../../features/organizations/api.ts',
  )
  return {
    ...actual,
    getCurrentOrganization: vi.fn(),
    listMyOrganizations: vi.fn(),
  }
})

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Theme>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ExpensesPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

const SAMPLE_CATEGORIES: expensesApi.ExpenseCategory[] = [
  {
    id: 'cat-1',
    organizationId: 'org-1',
    name: 'Rent',
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cat-2',
    organizationId: 'org-1',
    name: 'Old Category',
    isArchived: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const SAMPLE_EXPENSE: expensesApi.ExpenseItem = {
  id: 'exp-1',
  organizationId: 'org-1',
  categoryId: 'cat-1',
  categoryName: 'Rent',
  categoryArchived: false,
  createdByUserId: 'u-1',
  createdByName: 'Alice Owner',
  expenseDate: '2026-03-10',
  description: 'March office rent',
  amount: 25000,
  currencyCode: 'USD',
  supplierName: 'Landlord Co',
  paymentMethod: 'bank_transfer',
  reference: 'RENT-03',
  status: 'recorded',
  voidedAt: null,
  voidedByUserId: null,
  voidReason: null,
  version: 1,
  createdAt: '2026-03-10T08:00:00.000Z',
  updatedAt: '2026-03-10T08:00:00.000Z',
}

describe('ExpensesPage (INSTRUCTION-018 Part C)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useOrganizationStore.setState({ currentOrganizationId: 'org-1' })

    vi.mocked(orgsApi.getCurrentOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Ltd',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      settings: null,
      status: 'active',
      suspendedReason: null,
      suspendedAt: null,
      subscription: {
        planCode: 'starter',
        planName: 'Starter',
        state: 'active',
        trialEndsAt: null,
        paidUntil: '2027-01-01T00:00:00.000Z',
        daysRemaining: 200,
        canWrite: true,
        limits: { maxUsers: 5, maxInvoicesPerMonth: 100 },
        usage: { users: 1, invoicesThisMonth: 0 },
      },
    } as never)

    vi.mocked(expensesApi.listExpenseCategories).mockResolvedValue(SAMPLE_CATEGORIES)
    vi.mocked(expensesApi.listExpenses).mockResolvedValue({
      items: [SAMPLE_EXPENSE],
      pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      totalsByCurrency: [{ currencyCode: 'USD', totalAmount: 25000, count: 1 }],
    })
  })

  it('shows Manage categories, Edit, and Void for owners/admins and hides them for members', async () => {
    vi.mocked(orgsApi.listMyOrganizations).mockResolvedValue([
      { id: 'org-1', name: 'Acme Ltd', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
    ])

    const { unmount } = renderPage()
    expect(await screen.findByText('March office rent')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Manage categories' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Void' })).toBeInTheDocument()
    unmount()

    // Now render as Member
    vi.mocked(orgsApi.listMyOrganizations).mockResolvedValue([
      { id: 'org-1', name: 'Acme Ltd', countryCode: 'US', baseCurrency: 'USD', role: 'member' },
    ])
    renderPage()
    expect(await screen.findByText('March office rent')).toBeInTheDocument()
    expect(screen.getByText(/Showing your own recorded expenses/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Manage categories' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Void' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeEnabled()
  })

  it('prevents duplicate creation on double click of Save and converts normal units to minor units', async () => {
    vi.mocked(orgsApi.listMyOrganizations).mockResolvedValue([
      { id: 'org-1', name: 'Acme Ltd', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
    ])

    let resolveCreate!: (value: expensesApi.ExpenseItem) => void
    vi.mocked(expensesApi.createExpense).mockImplementation(
      () =>
        new Promise<expensesApi.ExpenseItem>((resolve) => {
          resolveCreate = resolve
        }),
    )

    renderPage()
    expect(await screen.findByText('March office rent')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }))
    fireEvent.change(screen.getByLabelText(/Description/i), {
      target: { value: 'Double-click test' },
    })
    fireEvent.change(screen.getByLabelText(/Amount/i), {
      target: { value: '49.95' },
    })

    const saveBtn = screen.getByRole('button', { name: 'Save' })
    // Rapid double click
    fireEvent.click(saveBtn)
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(expensesApi.createExpense).toHaveBeenCalledTimes(1)
    })
    expect(vi.mocked(expensesApi.createExpense).mock.calls[0][0]).toMatchObject({
      description: 'Double-click test',
      amount: 4995,
      currencyCode: 'USD',
    })

    resolveCreate(SAMPLE_EXPENSE)
  })

  it('explains read-only state and disables write controls when suspended', async () => {
    vi.mocked(orgsApi.listMyOrganizations).mockResolvedValue([
      { id: 'org-1', name: 'Acme Ltd', countryCode: 'US', baseCurrency: 'USD', role: 'owner' },
    ])
    vi.mocked(orgsApi.getCurrentOrganization).mockResolvedValue({
      id: 'org-1',
      name: 'Acme Ltd',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      settings: null,
      status: 'suspended',
      suspendedReason: 'Billing issue',
      suspendedAt: '2026-03-01T00:00:00.000Z',
      subscription: {
        planCode: 'starter',
        planName: 'Starter',
        state: 'active',
        trialEndsAt: null,
        paidUntil: '2027-01-01T00:00:00.000Z',
        daysRemaining: 200,
        canWrite: false,
        limits: { maxUsers: 5, maxInvoicesPerMonth: 100 },
        usage: { users: 1, invoicesThisMonth: 0 },
      },
    } as never)

    renderPage()
    expect(await screen.findByText('March office rent')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Void' })).toBeDisabled()
  })
})
