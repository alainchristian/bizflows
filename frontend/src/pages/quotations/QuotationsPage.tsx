import { Badge, Button } from '@radix-ui/themes'
import { useQuery } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useNavigate } from 'react-router-dom'
import { DataTable } from '../../components/DataTable.tsx'
import { MetricStrip } from '../../components/MetricStrip.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { listCustomers } from '../../features/crm/api.ts'
import { fromPriceAmount } from '../../features/catalog/schemas.ts'
import {
  listQuotations,
  type Quotation,
  type QuotationStatus,
} from '../../features/quotations/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_COLOR: Record<QuotationStatus, 'gray' | 'blue' | 'green' | 'red' | 'amber'> = {
  draft: 'gray',
  sent: 'blue',
  accepted: 'green',
  rejected: 'red',
  expired: 'amber',
}

export function QuotationsPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)

  const { data: quotations, isLoading } = useQuery({
    queryKey: ['quotations', currentOrganizationId],
    queryFn: listQuotations,
    enabled: currentOrganizationId !== null,
  })

  const { data: customers } = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })
  const customerNameById = new Map((customers ?? []).map((customer) => [customer.id, customer.name]))

  const columns: ColumnDef<Quotation, unknown>[] = [
    {
      header: 'Number',
      accessorFn: (q) => `Q-${String(q.number).padStart(4, '0')}`,
      cell: (c) => <span className="font-numeric font-medium">{c.getValue() as string}</span>,
    },
    {
      header: 'Customer',
      accessorFn: (q) => customerNameById.get(q.customerId) ?? 'Unknown',
    },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: (c) => (
        <Badge color={STATUS_COLOR[c.getValue() as QuotationStatus]}>{c.getValue() as string}</Badge>
      ),
    },
    {
      header: 'Total',
      accessorFn: (q) => `${fromPriceAmount(q.totalAmount)} ${q.currencyCode}`,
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

  const all = quotations ?? []
  const currency = all[0]?.currencyCode ?? 'USD'
  const totalValue = all.reduce((sum, q) => sum + q.totalAmount, 0)
  const acceptedValue = all
    .filter((q) => q.status === 'accepted')
    .reduce((sum, q) => sum + q.totalAmount, 0)
  const sentCount = all.filter((q) => q.status === 'sent').length
  const draftCount = all.filter((q) => q.status === 'draft').length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales & Billing"
        title="Quotations"
        description="Prepare snapshotted client proposals and convert accepted quotes into invoices."
        actions={<Button onClick={() => navigate('/quotations/new')}>New quotation</Button>}
      />

      {quotations && (
        <MetricStrip
          items={[
            { label: 'Quoted Volume', value: fromPriceAmount(totalValue), unit: currency },
            {
              label: 'Accepted',
              value: fromPriceAmount(acceptedValue),
              unit: currency,
              accent: 'pine',
            },
            { label: 'Awaiting Reply', value: String(sentCount), detail: 'Sent to client' },
            { label: 'Drafts', value: String(draftCount) },
          ]}
        />
      )}

      <div>
        {isLoading && <p className="text-sm text-[var(--color-ink-muted)]">Loading...</p>}
        {quotations && (
          <DataTable
            columns={columns}
            data={quotations}
            searchPlaceholder="Search quotations..."
            emptyMessage="No quotations yet."
            onRowClick={(quotation) => navigate(`/quotations/${quotation.id}`)}
          />
        )}
      </div>
    </div>
  )
}
