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
import { listInvoices, type Invoice, type InvoiceStatus } from '../../features/invoicing/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { formatMoney, formatTotalsByCurrency } from '../../lib/intl.ts'
import { formatReportLabel } from '../../lib/report-money.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_TONE: Record<InvoiceStatus, StatusTone> = {
  draft: 'neutral',
  sent: 'brand',
  partially_paid: 'warning',
  paid: 'success',
  overdue: 'danger',
  void: 'neutral',
}

const FILTER_OPTIONS: { value: 'all' | InvoiceStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Issued' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'paid', label: 'Paid' },
  { value: 'void', label: 'Void' },
]

export function InvoicesPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all')

  const invoicesQuery = useQuery({
    queryKey: ['invoices', currentOrganizationId],
    queryFn: listInvoices,
    enabled: currentOrganizationId !== null,
  })
  const customersQuery = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })
  const invoices = invoicesQuery.data
  const isLoading = invoicesQuery.isLoading
  const customerNameById = new Map(
    (customersQuery.data ?? []).map((customer) => [customer.id, customer.name]),
  )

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
      cell: (c) => {
        const s = c.getValue() as InvoiceStatus
        return <StatusBadge tone={STATUS_TONE[s]}>{formatReportLabel(s)}</StatusBadge>
      },
    },
    {
      header: 'Due date',
      accessorKey: 'dueDate',
      cell: (c) => (
        <span className="font-numeric text-xs text-[var(--bf-text-secondary)]">
          {c.getValue() as string}
        </span>
      ),
    },
    {
      header: 'Total',
      accessorFn: (invoice) => formatMoney(invoice.totalAmount, invoice.currencyCode),
      cell: (c) => <span className="font-numeric font-medium">{c.getValue() as string}</span>,
    },
    {
      header: 'Balance due',
      accessorFn: (invoice) => formatMoney(invoice.balanceDue, invoice.currencyCode),
      cell: (c) => <span className="font-numeric">{c.getValue() as string}</span>,
    },
  ]

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  const all = invoices ?? []
  const filtered = statusFilter === 'all' ? all : all.filter((i) => i.status === statusFilter)
  const issued = all.filter((i) => i.status !== 'draft' && i.status !== 'void')
  const totalBilledDisplay = formatTotalsByCurrency(issued, (i) => i.currencyCode, (i) => i.totalAmount)
  const outstandingDisplay = formatTotalsByCurrency(issued, (i) => i.currencyCode, (i) => i.balanceDue)
  const overdueCount = issued.filter((i) => i.status === 'overdue').length
  const draftCount = all.filter((i) => i.status === 'draft').length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales & Billing"
        title="Invoices"
        description="Sequentially numbered client invoices with automated overdue tracking and credit notes."
        actions={
          <Button
            disabled={!canWrite}
            title={writeDisabledReason}
            onClick={() => navigate('/invoices/new')}
          >
            New invoice
          </Button>
        }
      />

      {invoicesQuery.isError && (
        <QueryErrorBanner
          title="Could not load invoices"
          error={invoicesQuery.error}
          onRetry={() => {
            void invoicesQuery.refetch()
            if (customersQuery.isError) void customersQuery.refetch()
          }}
        />
      )}

      {invoices && !invoicesQuery.isError && (
        <MetricStrip
          items={[
            { label: 'Total Billed', value: totalBilledDisplay },
            { label: 'Outstanding', value: outstandingDisplay, accent: 'brand' },
            {
              label: 'Overdue',
              value: String(overdueCount),
              accent: overdueCount > 0 ? 'danger' : 'success',
            },
            { label: 'Drafts', value: String(draftCount) },
          ]}
        />
      )}

      <div>
        {isLoading && <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>}
        {invoices && !invoicesQuery.isError && (
          <DataTable
            columns={columns}
            data={filtered}
            searchPlaceholder="Search invoices..."
            emptyMessage="No invoices yet."
            onRowClick={(invoice) => navigate(`/invoices/${invoice.id}`)}
            toolbarExtra={
              <div className="flex flex-wrap items-center gap-1">
                {FILTER_OPTIONS.map((opt) => (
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
