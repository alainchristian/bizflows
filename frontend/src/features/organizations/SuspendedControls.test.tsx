import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Theme } from '@radix-ui/themes'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountPage } from '../../pages/AccountPage.tsx'
import { BillingPage } from '../../pages/billing/BillingPage.tsx'
import { CatalogPage } from '../../pages/catalog/CatalogPage.tsx'
import { CustomerDetailPage } from '../../pages/crm/CustomerDetailPage.tsx'
import { LeadsPage } from '../../pages/crm/LeadsPage.tsx'
import { InvoiceBuilderPage } from '../../pages/invoicing/InvoiceBuilderPage.tsx'
import { InvoiceDetailPage } from '../../pages/invoicing/InvoiceDetailPage.tsx'
import { InvoicesPage } from '../../pages/invoicing/InvoicesPage.tsx'
import { CreateOrganizationPage } from '../../pages/organizations/CreateOrganizationPage.tsx'
import { PaymentsPage } from '../../pages/payments/PaymentsPage.tsx'
import { QuotationBuilderPage } from '../../pages/quotations/QuotationBuilderPage.tsx'
import { QuotationDetailPage } from '../../pages/quotations/QuotationDetailPage.tsx'
import { QuotationsPage } from '../../pages/quotations/QuotationsPage.tsx'
import { TaxRulesPage } from '../../pages/tax/TaxRulesPage.tsx'
import { TeamPage } from '../../pages/team/TeamPage.tsx'
import { useAuthStore } from '../../stores/auth-store.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import {
  OWNER_SUSPENDED_CREATE_ORG_REASON,
  SUSPENDED_WRITE_DISABLED_REASON,
} from './use-organization-write-access.ts'

vi.mock('./api.ts', async () => {
  const actual = await vi.importActual<typeof import('./api.ts')>('./api.ts')
  return {
    ...actual,
    getCurrentOrganization: vi.fn(),
    listMyOrganizations: vi.fn(),
    getCurrentOrganizationBilling: vi.fn(),
    getCanCreateOrganization: vi.fn().mockResolvedValue({ canCreate: true, reason: null }),
  }
})

vi.mock('../auth/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../auth/api.ts')>('../auth/api.ts')
  return { ...actual, meRequest: vi.fn() }
})

vi.mock('../document-sharing/api.ts', () => ({
  getInvoiceShareLink: vi.fn().mockResolvedValue({ active: false, url: null, createdAt: null }),
  createInvoiceShareLink: vi.fn(),
  revokeInvoiceShareLink: vi.fn(),
  getQuotationShareLink: vi.fn().mockResolvedValue({ active: false, url: null, createdAt: null }),
  createQuotationShareLink: vi.fn(),
  revokeQuotationShareLink: vi.fn(),
}))

vi.mock('../invoicing/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../invoicing/api.ts')>('../invoicing/api.ts')
  return {
    ...actual,
    listInvoices: vi.fn(),
    getInvoice: vi.fn(),
    listCreditNotes: vi.fn(),
  }
})

vi.mock('../quotations/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../quotations/api.ts')>('../quotations/api.ts')
  return {
    ...actual,
    listQuotations: vi.fn(),
    getQuotation: vi.fn(),
  }
})

vi.mock('../crm/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../crm/api.ts')>('../crm/api.ts')
  return {
    ...actual,
    listLeads: vi.fn(),
    listCustomers: vi.fn(),
    getCustomer: vi.fn(),
  }
})

vi.mock('../payments/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../payments/api.ts')>('../payments/api.ts')
  return {
    ...actual,
    listPayments: vi.fn(),
    listInvoicePayments: vi.fn(),
  }
})

vi.mock('../catalog/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../catalog/api.ts')>('../catalog/api.ts')
  return { ...actual, listCatalogItems: vi.fn() }
})

vi.mock('../tax/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../tax/api.ts')>('../tax/api.ts')
  return { ...actual, listTaxRules: vi.fn() }
})

vi.mock('../team/api.ts', async () => {
  const actual = await vi.importActual<typeof import('../team/api.ts')>('../team/api.ts')
  return { ...actual, listMembers: vi.fn(), listInvitations: vi.fn() }
})

import { meRequest } from '../auth/api.ts'
import { listCatalogItems } from '../catalog/api.ts'
import { getCustomer, listCustomers, listLeads } from '../crm/api.ts'
import { getInvoice, listCreditNotes, listInvoices } from '../invoicing/api.ts'
import { listInvoicePayments, listPayments } from '../payments/api.ts'
import { getQuotation, listQuotations } from '../quotations/api.ts'
import { listTaxRules } from '../tax/api.ts'
import { listInvitations, listMembers } from '../team/api.ts'
import {
  getCurrentOrganization,
  getCurrentOrganizationBilling,
  listMyOrganizations,
} from './api.ts'

function renderAt(path: string, element: React.ReactNode, routePath = path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <Theme>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={routePath} element={element} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Theme>,
  )
}

describe('Suspended business read-only controls (Part C)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.getState().setAuth({
      accessToken: 'jwt',
      refreshToken: 'ref',
      user: {
        id: 'u-1',
        email: 'owner@acme.test',
        fullName: 'Owner User',
        emailVerified: true,
        emailVerifiedAt: '2026-12-01T00:00:00.000Z',
      },
    })
    useOrganizationStore.getState().setCurrentOrganizationId('org-susp')

    vi.mocked(getCurrentOrganization).mockResolvedValue({
      id: 'org-susp',
      name: 'Suspended Co',
      countryCode: 'US',
      baseCurrency: 'USD',
      timezone: 'UTC',
      industry: null,
      status: 'suspended',
      settings: {
        id: 'set-1',
        organizationId: 'org-susp',
        logoUrl: null,
        invoiceNumberPrefix: 'INV-',
        invoiceNumberNext: 5,
        dateFormat: 'YYYY-MM-DD',
        taxInclusivePricing: false,
      },
    })
    vi.mocked(listMyOrganizations).mockResolvedValue([
      {
        id: 'org-susp',
        name: 'Suspended Co',
        countryCode: 'US',
        baseCurrency: 'USD',
        role: 'owner',
      },
    ])
    vi.mocked(meRequest).mockResolvedValue({
      id: 'u-1',
      email: 'owner@acme.test',
      fullName: 'Owner User',
      emailVerified: true,
      emailVerifiedAt: '2026-12-01T00:00:00.000Z',
    })
    vi.mocked(listCustomers).mockResolvedValue([])
    vi.mocked(listCatalogItems).mockResolvedValue([])
    vi.mocked(listTaxRules).mockResolvedValue([])
    vi.mocked(listInvoices).mockResolvedValue([])
    vi.mocked(listQuotations).mockResolvedValue([])
    vi.mocked(listPayments).mockResolvedValue([])
  })

  it('disables create/mutate buttons on list pages (Invoices, Quotations, Leads, Catalog, Tax, Payments)', async () => {
    const { unmount } = renderAt('/invoices', <InvoicesPage />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /new invoice/i })).toBeDisabled(),
    )
    expect(screen.getByRole('button', { name: /new invoice/i })).toHaveAttribute(
      'title',
      SUSPENDED_WRITE_DISABLED_REASON,
    )
    unmount()

    const r2 = renderAt('/quotations', <QuotationsPage />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /new quotation/i })).toBeDisabled(),
    )
    r2.unmount()

    vi.mocked(listLeads).mockResolvedValue([
      {
        id: 'lead-1',
        fullName: 'Alex Prospect',
        companyName: null,
        email: 'alex@prospect.test',
        phone: null,
        source: null,
        status: 'qualified',
        convertedCustomerId: null,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ])
    const r3 = renderAt('/crm/leads', <LeadsPage />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /new lead/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /^convert$/i })).toBeDisabled()
    })
    r3.unmount()

    vi.mocked(listCatalogItems).mockResolvedValue([
      {
        id: 'item-1',
        name: 'Consulting Hour',
        description: null,
        type: 'service',
        priceAmount: 10000,
        currencyCode: 'USD',
        sku: null,
        taxRuleId: null,
        isActive: true,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ])
    const r4 = renderAt('/catalog', <CatalogPage />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /new item/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /^edit$/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /deactivate/i })).toBeDisabled()
    })
    r4.unmount()

    vi.mocked(listTaxRules).mockResolvedValue([
      {
        id: 'tax-1',
        name: 'VAT',
        rateBasisPoints: 1500,
        isInclusive: false,
        isActive: true,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ])
    const r5 = renderAt('/tax-rules', <TaxRulesPage />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /new tax rule/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /^edit$/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /deactivate/i })).toBeDisabled()
    })
    r5.unmount()

    vi.mocked(listPayments).mockResolvedValue([
      {
        id: 'pay-1',
        organizationId: 'org-susp',
        invoiceId: 'inv-1',
        customerId: 'cust-1',
        amount: 5000,
        currencyCode: 'USD',
        method: 'bank_transfer',
        status: 'completed',
        provider: 'manual',
        providerReference: 'WIRE-1',
        notes: null,
        paidAt: '2026-12-10T00:00:00.000Z',
        refundedAt: null,
        refundReason: null,
        createdAt: '2026-12-10T00:00:00.000Z',
      },
    ])
    const r6 = renderAt('/payments', <PaymentsPage />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^refund$/i })).toBeDisabled())
    r6.unmount()
  })

  it('disables submit and shows explanation on forms opened directly by URL (InvoiceBuilderPage, QuotationBuilderPage)', async () => {
    const r1 = renderAt('/invoices/new', <InvoiceBuilderPage />)
    expect(await screen.findByText(SUSPENDED_WRITE_DISABLED_REASON)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /create invoice/i })).toBeDisabled()
    r1.unmount()

    const r2 = renderAt('/quotations/new', <QuotationBuilderPage />)
    expect(await screen.findByText(SUSPENDED_WRITE_DISABLED_REASON)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /create quotation/i })).toBeDisabled()
    r2.unmount()
  })

  it('disables mutating controls on detail pages while keeping Download PDF enabled', async () => {
    vi.mocked(getCustomer).mockResolvedValue({
      id: 'cust-1',
      name: 'Client Corp',
      email: 'client@corp.test',
      phone: null,
      convertedFromLeadId: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      contacts: [],
      notes: [],
    })
    vi.mocked(getInvoice).mockResolvedValue({
      id: 'inv-1',
      customerId: 'cust-1',
      quotationId: null,
      numberPrefix: 'INV-',
      number: 1,
      status: 'sent',
      currencyCode: 'USD',
      subtotalAmount: 10000,
      taxTotalAmount: 0,
      totalAmount: 10000,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: 10000,
      dueDate: '2027-01-15',
      notes: null,
      pdfStorageKey: 'org/org-susp/invoices/inv-1/invoice-1.pdf',
      sentAt: '2026-12-05T00:00:00.000Z',
      createdAt: '2026-12-05T00:00:00.000Z',
      items: [],
    })
    vi.mocked(listInvoicePayments).mockResolvedValue({
      invoiceId: 'inv-1',
      totalAmount: 10000,
      creditedAmount: 0,
      paidAmount: 0,
      remainingAmount: 10000,
      balanceDue: 10000,
      currencyCode: 'USD',
      payments: [],
    })
    vi.mocked(listCreditNotes).mockResolvedValue([])

    const r1 = renderAt('/invoices/inv-1', <InvoiceDetailPage />, '/invoices/:id')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /record payment/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /share link/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /void invoice/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /issue credit note/i })).toBeDisabled()
      // Download PDF stays enabled for viewing/exporting
      expect(screen.getByRole('button', { name: /download pdf/i })).toBeEnabled()
    })
    r1.unmount()

    vi.mocked(getQuotation).mockResolvedValue({
      id: 'q-1',
      customerId: 'cust-1',
      number: 1,
      status: 'sent',
      currencyCode: 'USD',
      subtotalAmount: 10000,
      taxTotalAmount: 0,
      totalAmount: 10000,
      validUntil: null,
      notes: null,
      pdfStorageKey: 'org/org-susp/quotations/q-1/quotation-1.pdf',
      sentAt: '2026-12-05T00:00:00.000Z',
      respondedAt: null,
      createdAt: '2026-12-05T00:00:00.000Z',
      items: [],
    })
    const r2 = renderAt('/quotations/q-1', <QuotationDetailPage />, '/quotations/:id')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /mark accepted/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /mark rejected/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /mark expired/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /download pdf/i })).toBeEnabled()
    })
    r2.unmount()

    const r3 = renderAt('/crm/customers/cust-1', <CustomerDetailPage />, '/crm/customers/:id')
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add contact/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /add note/i })).toBeDisabled()
    })
    r3.unmount()
  })

  it('disables mutating controls on Team, Account Settings, and Billing pages', async () => {
    vi.mocked(listMembers).mockResolvedValue([
      {
        membershipId: 'm-1',
        userId: 'u-1',
        fullName: 'Owner User',
        email: 'owner@acme.test',
        role: 'owner',
      },
      {
        membershipId: 'm-2',
        userId: 'u-2',
        fullName: 'Member User',
        email: 'member@acme.test',
        role: 'member',
      },
    ])
    vi.mocked(listInvitations).mockResolvedValue([
      {
        id: 'inv-t-1',
        organizationId: 'org-susp',
        email: 'pending@acme.test',
        role: 'member',
        status: 'pending',
        createdAt: '2026-12-03T00:00:00.000Z',
      },
    ])

    const r1 = renderAt('/team', <TeamPage />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^remove$/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /^revoke$/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled()
    })
    r1.unmount()

    const r2 = renderAt('/account', <AccountPage />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save settings/i })).toBeDisabled()
      expect(screen.getByRole('button', { name: /log out/i })).toBeEnabled()
    })
    r2.unmount()

    vi.mocked(getCurrentOrganizationBilling).mockResolvedValue({
      planCode: 'free',
      planName: 'Free',
      state: 'expired',
      trialEndsAt: null,
      paidUntil: null,
      graceEndsAt: null,
      freeChosenAt: null,
      daysLeft: 0,
      inGracePeriod: false,
      upcomingPlanCode: null,
      upcomingPlanName: null,
      upcomingPlanStartsAt: null,
      isOwner: true,
      organizationCurrency: 'USD',
      limits: { maxUsers: 1, maxInvoicesPerMonth: 10 },
      usage: { users: 1, members: 1, pendingInvitations: 0, invoicesThisMonth: 0 },
      plans: [],
    })
    const r3 = renderAt('/billing', <BillingPage />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /switch to free/i })).toBeDisabled(),
    )
    r3.unmount()
  })

  it('R10: disables New Organization controls and CreateOrganizationPage for an owner of a suspended business, but keeps them enabled for a member who owns no suspended business', async () => {
    const { getCanCreateOrganization } = await import('./api.ts')

    // Case 1: Owner of a suspended business -> canCreate: false
    vi.mocked(getCanCreateOrganization).mockResolvedValue({
      canCreate: false,
      reason: OWNER_SUSPENDED_CREATE_ORG_REASON,
    })

    const rAccount = renderAt('/account', <AccountPage />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /\+ new organization/i })).toBeDisabled(),
    )
    rAccount.unmount()

    const rCreateOwner = renderAt('/organizations/new', <CreateOrganizationPage />)
    expect(await screen.findByText(OWNER_SUSPENDED_CREATE_ORG_REASON)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /create organization/i })).toBeDisabled()
    rCreateOwner.unmount()

    // Case 2: Member of a suspended business who owns no suspended business -> canCreate: true
    vi.mocked(getCanCreateOrganization).mockResolvedValue({
      canCreate: true,
      reason: null,
    })

    const rAccountMember = renderAt('/account', <AccountPage />)
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /\+ new organization/i })).toBeInTheDocument(),
    )
    rAccountMember.unmount()

    const rCreateMember = renderAt('/organizations/new', <CreateOrganizationPage />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /create organization/i })).toBeEnabled(),
    )
    rCreateMember.unmount()
  })
})
