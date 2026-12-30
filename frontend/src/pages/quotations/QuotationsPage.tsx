import { Button } from '@radix-ui/themes'
import { useQuery } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DataTable } from '../../components/DataTable.tsx'
import { MetricStrip } from '../../components/MetricStrip.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { QueryErrorBanner } from '../../components/QueryErrorBanner.tsx'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'
import { listCustomers } from '../../features/crm/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import {
  listQuotations,
  type Quotation,
  type QuotationStatus,
} from '../../features/quotations/api.ts'
import { formatMoney, formatTotalsByCurrency } from '../../lib/intl.ts'
import { formatReportLabel } from '../../lib/report-money.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_TONE: Record<QuotationStatus, StatusTone> = {
  draft: 'neutral',
  sent: 'brand',
  accepted: 'success',
  rejected: 'danger',
  expired: 'warning',
}

const FILTERS: { value: 'all' | QuotationStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Issued' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'expired', label: 'Expired' },
]

export function QuotationsPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [statusFilter, setStatusFilter] = useState<'all' | QuotationStatus>('all')

  const quotationsQuery = useQuery({
    queryKey: ['quotations', currentOrganizationId],
    queryFn: listQuotations,
    enabled: currentOrganizationId !== null,
  })
  const customersQuery = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })
  const quotations = quotationsQuery.data
  const isLoading = quotationsQuery.isLoading
  const customerNameById = new Map(
    (customersQuery.data ?? []).map((customer) => [customer.id, customer.name]),
  )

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
      cell: (c) => {
        const s = c.getValue() as QuotationStatus
        return <StatusBadge tone={STATUS_TONE[s]}>{formatReportLabel(s)}</StatusBadge>
      },
    },
    {
      header: 'Total',
      accessorFn: (q) => formatMoney(q.totalAmount, q.currencyCode),
      cell: (c) => <span className="font-numeric font-medium">{c.getValue() as string}</span>,
    },
  ]

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  const all = quotations ?? []
  const filtered = statusFilter === 'all' ? all : all.filter((q) => q.status === statusFilter)
  const totalValueDisplay = formatTotalsByCurrency(all, (q) => q.currencyCode, (q) => q.totalAmount)
  const acceptedValueDisplay = formatTotalsByCurrency(
    all.filter((q) => q.status === 'accepted'),
    (q) => q.currencyCode,
    (q) => q.totalAmount,
  )
  const sentCount = all.filter((q) => q.status === 'sent').length
  const draftCount = all.filter((q) => q.status === 'draft').length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales & Billing"
        title="Quotations"
        description="Prepare snapshotted client proposals and convert accepted quotes into invoices."
        actions={
          <Button
            disabled={!canWrite}
            title={writeDisabledReason}
            onClick={() => navigate('/quotations/new')}
          >
            New quotation
          </Button>
        }
      />

      {quotationsQuery.isError && (
        <QueryErrorBanner
          title="Could not load quotations"
          error={quotationsQuery.error}
          onRetry={() => {
            void quotationsQuery.refetch()
            if (customersQuery.isError) void customersQuery.refetch()
          }}
        />
      )}

      {quotations && !quotationsQuery.isError && (
        <MetricStrip
          items={[
            { label: 'Quoted Volume', value: totalValueDisplay },
            {
              label: 'Accepted',
              value: acceptedValueDisplay,
              accent: 'success',
            },
            { label: 'Awaiting Reply', value: String(sentCount), detail: 'Issued to client' },
            { label: 'Drafts', value: String(draftCount) },
          ]}
        />
      )}

      <div>
        {isLoading && <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>}
        {quotations && !quotationsQuery.isError && (
          <DataTable
            columns={columns}
            data={filtered}
            searchPlaceholder="Search quotations..."
            emptyMessage="No quotations yet."
            onRowClick={(quotation) => navigate(`/quotations/${quotation.id}`)}
            toolbarExtra={
              <div className="flex flex-wrap items-center gap-1">
                {FILTERS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStatusFilter(opt.value)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      statusFilter === opt.value
                        ? 'bg-[var(--bf-brand-soft)] text-[var(--bf-brand)]'
                        : 'text-[var(--bf-text-secondary)] hover:bg-[var(--bf-bg-subtle)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            }
          />
        )}
      </div>
    </div>
  )
}
