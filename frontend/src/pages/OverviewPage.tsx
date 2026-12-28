import { Badge, Button } from '@radix-ui/themes'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { MetricStrip } from '../components/MetricStrip.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { fromPriceAmount } from '../features/catalog/schemas.ts'
import { listCustomers, listLeads } from '../features/crm/api.ts'
import { listInvoices, type InvoiceStatus } from '../features/invoicing/api.ts'
import { getCurrentOrganization } from '../features/organizations/api.ts'
import { listQuotations, type QuotationStatus } from '../features/quotations/api.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

const INVOICE_COLOR: Record<InvoiceStatus, 'gray' | 'blue' | 'amber' | 'green' | 'red'> = {
  draft: 'gray',
  sent: 'blue',
  partially_paid: 'amber',
  paid: 'green',
  overdue: 'red',
  void: 'gray',
}

const QUOTATION_COLOR: Record<QuotationStatus, 'gray' | 'blue' | 'green' | 'red' | 'amber'> = {
  draft: 'gray',
  sent: 'blue',
  accepted: 'green',
  rejected: 'red',
  expired: 'amber',
}

export function OverviewPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)

  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const { data: invoices } = useQuery({
    queryKey: ['invoices', currentOrganizationId],
    queryFn: listInvoices,
    enabled: currentOrganizationId !== null,
  })
  const { data: quotations } = useQuery({
    queryKey: ['quotations', currentOrganizationId],
    queryFn: listQuotations,
    enabled: currentOrganizationId !== null,
  })
  const { data: leads } = useQuery({
    queryKey: ['crm', 'leads', currentOrganizationId],
    queryFn: listLeads,
    enabled: currentOrganizationId !== null,
  })
  const { data: customers } = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })

  if (currentOrganizationId === null) {
    return (
      <div className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6 text-sm text-[var(--color-ink-secondary)]">
        Create or select an organization first.{' '}
        <Link to="/organizations/new" className="font-medium text-[var(--color-vermilion)] underline">
          Create organization
        </Link>
      </div>
    )
  }

  const currency = organization?.baseCurrency ?? invoices?.[0]?.currencyCode ?? 'USD'
  const customerNameById = new Map((customers ?? []).map((c) => [c.id, c.name]))

  const outstandingCents = (invoices ?? [])
    .filter((i) => i.status === 'sent' || i.status === 'overdue' || i.status === 'partially_paid')
    .reduce((sum, i) => sum + i.totalAmount, 0)
  const overdueCount = (invoices ?? []).filter((i) => i.status === 'overdue').length
  const openQuotesCents = (quotations ?? [])
    .filter((q) => q.status === 'draft' || q.status === 'sent')
    .reduce((sum, q) => sum + q.totalAmount, 0)
  const activeLeadsCount = (leads ?? []).filter(
    (l) => l.status !== 'converted' && l.status !== 'lost',
  ).length

  const recentInvoices = (invoices ?? []).slice(0, 5)
  const recentQuotations = (quotations ?? []).slice(0, 5)

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow={organization ? `${organization.name} · ${organization.baseCurrency}` : 'Overview'}
        title="Financial Brief"
        description="Live ledger summary across your active pipeline, quotations, and issued invoices."
        actions={
          <>
            <Button variant="outline" color="gray" onClick={() => navigate('/quotations/new')}>
              New quotation
            </Button>
            <Button onClick={() => navigate('/invoices/new')}>New invoice</Button>
          </>
        }
      />

      <MetricStrip
        items={[
          {
            label: 'Outstanding Invoices',
            value: fromPriceAmount(outstandingCents),
            unit: currency,
            detail: `${(invoices ?? []).length} total invoices`,
          },
          {
            label: 'Overdue',
            value: String(overdueCount),
            detail: overdueCount > 0 ? 'Requires follow-up' : 'All accounts current',
            accent: overdueCount > 0 ? 'vermilion' : 'pine',
          },
          {
            label: 'Open Quotations',
            value: fromPriceAmount(openQuotesCents),
            unit: currency,
            detail: `${(quotations ?? []).length} total quotations`,
          },
          {
            label: 'Active Pipeline',
            value: `${activeLeadsCount} leads`,
            detail: `${(customers ?? []).length} active customers`,
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Invoices */}
        <section className="border border-[var(--color-ink)] bg-[var(--color-surface)]">
          <div className="flex items-center justify-between border-b border-[var(--color-ink)] bg-[var(--color-paper)] px-5 py-3">
            <h2 className="font-numeric text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--color-ink)]">
              Recent Invoices
            </h2>
            <Link
              to="/invoices"
              className="font-numeric text-[11px] uppercase tracking-wider text-[var(--color-vermilion)] hover:underline"
            >
              View all →
            </Link>
          </div>
          {recentInvoices.length === 0 ? (
            <p className="p-6 text-sm text-[var(--color-ink-muted)]">No invoices issued yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-hairline)]">
              {recentInvoices.map((inv) => (
                <li key={inv.id}>
                  <Link
                    to={`/invoices/${inv.id}`}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--color-paper)]"
                  >
                    <div className="min-w-0">
                      <p className="font-numeric text-sm font-medium text-[var(--color-ink)]">
                        {inv.numberPrefix}
                        {String(inv.number).padStart(4, '0')}
                      </p>
                      <p className="truncate text-xs text-[var(--color-ink-secondary)]">
                        {customerNameById.get(inv.customerId) ?? 'Customer'} · Due {inv.dueDate}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Badge color={INVOICE_COLOR[inv.status]}>{inv.status}</Badge>
                      <span className="font-numeric text-sm font-medium">
                        {fromPriceAmount(inv.totalAmount)} {inv.currencyCode}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Recent Quotations */}
        <section className="border border-[var(--color-ink)] bg-[var(--color-surface)]">
          <div className="flex items-center justify-between border-b border-[var(--color-ink)] bg-[var(--color-paper)] px-5 py-3">
            <h2 className="font-numeric text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--color-ink)]">
              Recent Quotations
            </h2>
            <Link
              to="/quotations"
              className="font-numeric text-[11px] uppercase tracking-wider text-[var(--color-vermilion)] hover:underline"
            >
              View all →
            </Link>
          </div>
          {recentQuotations.length === 0 ? (
            <p className="p-6 text-sm text-[var(--color-ink-muted)]">No quotations created yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--color-hairline)]">
              {recentQuotations.map((q) => (
                <li key={q.id}>
                  <Link
                    to={`/quotations/${q.id}`}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--color-paper)]"
                  >
                    <div className="min-w-0">
                      <p className="font-numeric text-sm font-medium text-[var(--color-ink)]">
                        Q-{String(q.number).padStart(4, '0')}
                      </p>
                      <p className="truncate text-xs text-[var(--color-ink-secondary)]">
                        {customerNameById.get(q.customerId) ?? 'Customer'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Badge color={QUOTATION_COLOR[q.status]}>{q.status}</Badge>
                      <span className="font-numeric text-sm font-medium">
                        {fromPriceAmount(q.totalAmount)} {q.currencyCode}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
