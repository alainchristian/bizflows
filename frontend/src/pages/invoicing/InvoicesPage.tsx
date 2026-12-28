import { Badge, Button } from '@radix-ui/themes'
import { useQuery } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useNavigate } from 'react-router-dom'
import { DataTable } from '../../components/DataTable.tsx'
import { MetricStrip } from '../../components/MetricStrip.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { fromPriceAmount } from '../../features/catalog/schemas.ts'
import { listCustomers } from '../../features/crm/api.ts'
import { listInvoices, type Invoice, type InvoiceStatus } from '../../features/invoicing/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_COLOR: Record<InvoiceStatus, 'gray' | 'blue' | 'amber' | 'green' | 'red'> = {
  draft: 'gray',
  sent: 'blue',
  partially_paid: 'amber',
  paid: 'green',
  overdue: 'red',
  void: 'gray',
}

export function InvoicesPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)

  const { data: invoices, isLoading } = useQuery({
    queryKey: ['invoices', currentOrganizationId],
    queryFn: listInvoices,
    enabled: currentOrganizationId !== null,
  })
  const { data: customers } = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })
  const customerNameById = new Map((customers ?? []).map((customer) => [customer.id, customer.name]))

  const columns: ColumnDef<Invoice, unknown>[] = [
    {
      header: 'Number',
      accessorFn: (invoice) => `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`,
      cell: (c) => <span className="font-numeric font-medium">{c.getValue() as string}</span>,
    },
    {
      header: 'Customer',
      accessorFn: (invoice) => customerNameById.get(invoice.customerId) ?? 'Unknown',
    },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: (c) => (
        <Badge color={STATUS_COLOR[c.getValue() as InvoiceStatus]}>{c.getValue() as string}</Badge>
      ),
    },
    {
      header: 'Due date',
      accessorKey: 'dueDate',
      cell: (c) => <span className="font-numeric">{c.getValue() as string}</span>,
    },
    {
      header: 'Total',
      accessorFn: (invoice) => `${fromPriceAmount(invoice.totalAmount)} ${invoice.currencyCode}`,
      cell: (c) => <span className="font-numeric">{c.getValue() as string}</span>,
    },
  ]

  if (currentOrganizationId === null) {
    return (
      <div className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6 text-sm text-[var(--color-ink-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  const all = invoices ?? []
  const currency = all[0]?.currencyCode ?? 'USD'
  const totalBilled = all
    .filter((i) => i.status !== 'void')
    .reduce((sum, i) => sum + i.totalAmount, 0)
  const outstanding = all
    .filter((i) => i.status === 'sent' || i.status === 'overdue' || i.status === 'partially_paid')
    .reduce((sum, i) => sum + i.totalAmount, 0)
  const overdueCount = all.filter((i) => i.status === 'overdue').length
  const draftCount = all.filter((i) => i.status === 'draft').length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales & Billing"
        title="Invoices"
        description="Sequentially numbered client invoices with automatic overdue tracking and credit notes."
        actions={<Button onClick={() => navigate('/invoices/new')}>New invoice</Button>}
      />

      {invoices && (
        <MetricStrip
          items={[
            { label: 'Total Billed', value: fromPriceAmount(totalBilled), unit: currency },
            { label: 'Outstanding', value: fromPriceAmount(outstanding), unit: currency },
            {
              label: 'Overdue',
              value: String(overdueCount),
              accent: overdueCount > 0 ? 'vermilion' : 'pine',
            },
            { label: 'Drafts', value: String(draftCount) },
          ]}
        />
      )}

      <div>
        {isLoading && <p className="text-sm text-[var(--color-ink-muted)]">Loading...</p>}
        {invoices && (
          <DataTable
            columns={columns}
            data={invoices}
            searchPlaceholder="Search invoices..."
            emptyMessage="No invoices yet."
            onRowClick={(invoice) => navigate(`/invoices/${invoice.id}`)}
          />
        )}
      </div>
    </div>
  )
}
