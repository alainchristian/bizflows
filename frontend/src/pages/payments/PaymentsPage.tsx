import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DataTable } from '../../components/DataTable.tsx'
import { MetricStrip } from '../../components/MetricStrip.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'
import { listCustomers } from '../../features/crm/api.ts'
import { listInvoices } from '../../features/invoicing/api.ts'
import { getCurrentOrganization, listMyOrganizations } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import {
  canRefundPayments,
  listPayments,
  PAYMENT_METHOD_LABELS,
  refundPayment,
  type Payment,
  type PaymentStatus,
} from '../../features/payments/api.ts'
import { ApiError } from '../../lib/api.ts'
import { formatMoney, formatTotalsByCurrency } from '../../lib/intl.ts'
import { formatUtcDate } from '../../lib/report-money.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_TONE: Record<PaymentStatus, StatusTone> = {
  completed: 'success',
  refunded: 'danger',
}

const FILTERS: { value: 'all' | PaymentStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'completed', label: 'Completed' },
  { value: 'refunded', label: 'Refunded' },
]

export function PaymentsPage() {
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all')
  const [refundTarget, setRefundTarget] = useState<Payment | null>(null)
  const [refundReason, setRefundReason] = useState('')

  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const { data: organizations } = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
  })
  const myRole = organizations?.find((o) => o.id === currentOrganizationId)?.role
  const canRefund = canRefundPayments(myRole)

  const { data: payments, isLoading } = useQuery({
    queryKey: ['payments', currentOrganizationId],
    queryFn: listPayments,
    enabled: currentOrganizationId !== null,
  })
  const { data: invoices } = useQuery({
    queryKey: ['invoices', currentOrganizationId],
    queryFn: listInvoices,
    enabled: currentOrganizationId !== null,
  })
  const { data: customers } = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })

  const refundMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => refundPayment(id, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payments'] })
      setRefundTarget(null)
      setRefundReason('')
    },
  })

  const customerNameById = new Map((customers ?? []).map((c) => [c.id, c.name]))
  const invoiceNumberById = new Map(
    (invoices ?? []).map((i) => [i.id, `${i.numberPrefix}${String(i.number).padStart(4, '0')}`]),
  )

  const columns: ColumnDef<Payment, unknown>[] = [
    {
      header: 'Invoice',
      accessorFn: (p) => invoiceNumberById.get(p.invoiceId) ?? p.invoiceId.slice(0, 8),
      cell: ({ row }) => (
        <Link
          to={`/invoices/${row.original.invoiceId}`}
          className="font-numeric font-medium text-[var(--bf-brand)] hover:underline"
        >
          {invoiceNumberById.get(row.original.invoiceId) ?? row.original.invoiceId.slice(0, 8)}
        </Link>
      ),
    },
    {
      header: 'Customer',
      accessorFn: (p) => customerNameById.get(p.customerId) ?? 'Unknown',
    },
    {
      header: 'Method',
      accessorKey: 'method',
      cell: (c) => PAYMENT_METHOD_LABELS[c.getValue() as Payment['method']],
    },
    {
      header: 'Reference',
      accessorKey: 'providerReference',
      cell: (c) => (
        <span className="font-numeric text-xs text-[var(--bf-text-muted)]">
          {(c.getValue() as string | null) ?? '—'}
        </span>
      ),
    },
    {
      header: 'Date',
      accessorFn: (p) => formatUtcDate(p.paidAt, organization?.timezone),
      cell: (c) => (
        <span className="font-numeric text-xs text-[var(--bf-text-secondary)]">
          {c.getValue() as string}
        </span>
      ),
    },
    {
      header: 'Amount',
      accessorFn: (p) => formatMoney(p.amount, p.currencyCode),
      cell: (c) => <span className="font-numeric font-medium">{c.getValue() as string}</span>,
    },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: (c) => {
        const s = c.getValue() as PaymentStatus
        return <StatusBadge tone={STATUS_TONE[s]}>{s}</StatusBadge>
      },
    },
    ...(canRefund
      ? [
          {
            id: 'actions',
            header: '',
            cell: ({ row }: { row: { original: Payment } }) =>
              row.original.status === 'completed' ? (
                <Button
                  size="1"
                  variant="soft"
                  color="red"
                  disabled={!canWrite}
                  title={writeDisabledReason}
                  onClick={(e) => {
                    e.stopPropagation()
                    setRefundTarget(row.original)
                  }}
                >
                  Refund
                </Button>
              ) : null,
          } satisfies ColumnDef<Payment, unknown>,
        ]
      : []),
  ]

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  const all = payments ?? []
  const filtered = statusFilter === 'all' ? all : all.filter((p) => p.status === statusFilter)
  const completedPayments = all.filter((p) => p.status === 'completed')
  const refundedPayments = all.filter((p) => p.status === 'refunded')
  const collectedDisplay = formatTotalsByCurrency(completedPayments, (p) => p.currencyCode, (p) => p.amount)
  const refundedDisplay = formatTotalsByCurrency(refundedPayments, (p) => p.currencyCode, (p) => p.amount)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales & Billing"
        title="Payments"
        description="Customer payments reconciled against invoices, including partial payments and refunds."
      />

      {payments && (
        <MetricStrip
          items={[
            {
              label: 'Total Collected',
              value: collectedDisplay,
              accent: 'success',
            },
            {
              label: 'Refunded',
              value: refundedDisplay,
              accent: refundedPayments.length > 0 ? 'danger' : 'default',
            },
            {
              label: 'Completed Payments',
              value: String(completedPayments.length),
            },
            {
              label: 'Total Transactions',
              value: String(all.length),
            },
          ]}
        />
      )}

      <div>
        {isLoading && <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>}
        {payments && (
          <DataTable
            columns={columns}
            data={filtered}
            searchPlaceholder="Search payments..."
            emptyMessage="No payments recorded yet. Open an issued invoice to record a payment."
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

      <SlideOver
        open={refundTarget !== null}
        onClose={() => {
          setRefundTarget(null)
          setRefundReason('')
        }}
        eyebrow="Financial Control"
        title="Refund Payment"
        description="Marks the payment as refunded and writes an immutable entry to the audit log."
      >
        {refundTarget && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (!refundReason.trim()) return
              refundMutation.mutate({ id: refundTarget.id, reason: refundReason.trim() })
            }}
          >
            {refundMutation.isError && (
              <Callout.Root color="red">
                <Callout.Text>
                  {refundMutation.error instanceof ApiError
                    ? refundMutation.error.message
                    : 'Could not refund payment.'}
                </Callout.Text>
              </Callout.Root>
            )}
            <div className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-3.5 text-sm">
              <p className="text-xs text-[var(--bf-text-muted)]">Amount to refund</p>
              <p className="font-numeric mt-0.5 text-base font-semibold">
                {formatMoney(refundTarget.amount, refundTarget.currencyCode)}
              </p>
            </div>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
              Refund reason
              <TextField.Root
                required
                placeholder="e.g. Duplicate wire transfer"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
              />
            </label>
            <div className="flex gap-2.5 pt-2">
              <Button
                type="submit"
                color="red"
                disabled={refundMutation.isPending || !canWrite}
                title={writeDisabledReason}
              >
                {refundMutation.isPending ? 'Refunding...' : 'Confirm refund'}
              </Button>
              <Button
                type="button"
                variant="outline"
                color="gray"
                onClick={() => setRefundTarget(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
      </SlideOver>
    </div>
  )
}
