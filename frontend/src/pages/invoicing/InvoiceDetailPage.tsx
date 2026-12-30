import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, Select, Table, TextArea, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx'
import { MetricStrip } from '../../components/MetricStrip.tsx'
import { ShareLinkPanel } from '../../components/ShareLinkPanel.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'
import { getCustomer } from '../../features/crm/api.ts'
import {
  createInvoiceShareLink,
  getInvoiceShareLink,
  revokeInvoiceShareLink,
} from '../../features/document-sharing/api.ts'
import {
  createCreditNote,
  getInvoice,
  getInvoicePdfUrl,
  issueInvoice,
  listCreditNotes,
  sendInvoice,
  voidInvoice,
  type InvoiceStatus,
} from '../../features/invoicing/api.ts'
import { canCreateCreditNotes, canVoidInvoices } from '../../features/invoicing/schemas.ts'
import { getCurrentOrganization, listMyOrganizations } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import {
  listInvoicePayments,
  PAYMENT_METHOD_LABELS,
  recordPayment,
  type PaymentMethod,
} from '../../features/payments/api.ts'
import { fromRateBasisPoints } from '../../features/tax/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { formatAmountInput, formatMoney, parseAmountToMinor } from '../../lib/intl.ts'
import { formatReportLabel, formatUtcDate } from '../../lib/report-money.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_TONE: Record<InvoiceStatus, StatusTone> = {
  draft: 'neutral',
  sent: 'brand',
  partially_paid: 'warning',
  paid: 'success',
  overdue: 'danger',
  void: 'neutral',
}

const creditNoteFormSchema = z.object({
  amount: z.string().min(1, 'Required'),
  reason: z.string().min(1, 'Reason is required'),
})
type CreditNoteFormValues = z.infer<typeof creditNoteFormSchema>

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [confirmIssueOpen, setConfirmIssueOpen] = useState(false)
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false)
  const [paymentDrawerOpen, setPaymentDrawerOpen] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer')
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')

  const { data: invoice, isLoading } = useQuery({
    queryKey: ['invoices', id],
    queryFn: () => getInvoice(id!),
    enabled: !!id,
  })
  const { data: paymentSummary } = useQuery({
    queryKey: ['payments', 'invoice', id],
    queryFn: () => listInvoicePayments(id!),
    enabled: !!id,
  })
  const { data: customer } = useQuery({
    queryKey: ['crm', 'customers', invoice?.customerId],
    queryFn: () => getCustomer(invoice!.customerId),
    enabled: !!invoice?.customerId,
  })
  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const { data: organizations } = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
  })
  const myRole = organizations?.find((org) => org.id === currentOrganizationId)?.role
  const { data: creditNotes } = useQuery({
    queryKey: ['invoices', id, 'credit-notes'],
    queryFn: () => listCreditNotes(id!),
    enabled: !!id,
  })
  const { data: shareLink } = useQuery({
    queryKey: ['invoices', id, 'share-link'],
    queryFn: () => getInvoiceShareLink(id!),
    enabled: Boolean(id && invoice && invoice.status !== 'draft'),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['invoices', id] })
    queryClient.invalidateQueries({ queryKey: ['invoices'] })
    queryClient.invalidateQueries({ queryKey: ['payments'] })
  }

  const issueMutation = useMutation({
    mutationFn: () => issueInvoice(id!),
    onSuccess: () => {
      setConfirmIssueOpen(false)
      invalidate()
    },
  })
  const sendMutation = useMutation({ mutationFn: () => sendInvoice(id!), onSuccess: invalidate })
  const voidMutation = useMutation({
    mutationFn: () => voidInvoice(id!),
    onSuccess: () => {
      setConfirmVoidOpen(false)
      invalidate()
    },
  })
  const pdfMutation = useMutation({
    mutationFn: () => getInvoicePdfUrl(id!),
    onSuccess: ({ url }) => window.open(url, '_blank', 'noopener,noreferrer'),
  })
  const createShareLinkMutation = useMutation({
    mutationFn: () => createInvoiceShareLink(id!),
    onSuccess: (data) => {
      queryClient.setQueryData(['invoices', id, 'share-link'], data)
    },
  })
  const revokeShareLinkMutation = useMutation({
    mutationFn: () => revokeInvoiceShareLink(id!),
    onSuccess: (data) => {
      queryClient.setQueryData(['invoices', id, 'share-link'], data)
    },
  })
  const recordPaymentMutation = useMutation({
    mutationFn: () => {
      const parsed = parseAmountToMinor(paymentAmount, invoice!.currencyCode)
      if (parsed === null || parsed <= 0) {
        throw new Error('Enter a valid, positive payment amount')
      }
      return recordPayment({
        invoiceId: id!,
        amount: parsed,
        method: paymentMethod,
        providerReference: paymentReference || undefined,
        notes: paymentNotes || undefined,
      })
    },
    onSuccess: () => {
      setPaymentDrawerOpen(false)
      setPaymentAmount('')
      setPaymentReference('')
      setPaymentNotes('')
      invalidate()
    },
  })

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreditNoteFormValues>({
    resolver: zodResolver(creditNoteFormSchema),
    defaultValues: { amount: '', reason: '' },
  })
  const creditNoteMutation = useMutation({
    mutationFn: (values: CreditNoteFormValues) => {
      const parsed = parseAmountToMinor(values.amount, invoice!.currencyCode)
      if (parsed === null || parsed <= 0) {
        throw new Error('Enter a valid, positive credit note amount')
      }
      return createCreditNote(id!, {
        amount: parsed,
        reason: values.reason,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices', id, 'credit-notes'] })
      invalidate()
      reset()
    },
  })

  const activeMutation = [
    issueMutation,
    sendMutation,
    voidMutation,
    creditNoteMutation,
    createShareLinkMutation,
    revokeShareLinkMutation,
  ].find((m) => m.isError)

  if (isLoading || !invoice) {
    return <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>
  }

  const invoiceNumber = `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`
  const creditedAmount = invoice.creditedAmount
  const paidAmount = invoice.paidAmount
  const balanceDue = invoice.balanceDue
  const canAcceptPayment =
    (invoice.status === 'sent' ||
      invoice.status === 'partially_paid' ||
      invoice.status === 'overdue') &&
    balanceDue > 0

  const openPaymentDrawer = () => {
    setPaymentAmount(formatAmountInput(balanceDue, invoice.currencyCode))
    setPaymentDrawerOpen(true)
  }

  const canShareInvoice = invoice.status !== 'draft' && invoice.status !== 'void'
  const canEmailInvoice = invoice.status !== 'void'
  const customerMissingEmail = Boolean(customer && !customer.email)
  const emailDisabledReason = !canWrite
    ? writeDisabledReason
    : customerMissingEmail
      ? 'This customer has no email address on file.'
      : undefined
  const businessTimezone = organization?.timezone ?? 'UTC'

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-xs text-[var(--bf-text-muted)]">
        <Link to="/invoices" className="hover:text-[var(--bf-text)]">
          ← Invoices
        </Link>
      </div>

      {activeMutation?.isError && (
        <Callout.Root color="red" role="alert">
          <Callout.Text>
            {activeMutation.error instanceof ApiError
              ? activeMutation.error.message
              : 'Something went wrong. Please try again.'}
            {activeMutation === sendMutation &&
              activeMutation.error instanceof ApiError &&
              /no email/i.test(activeMutation.error.message) && (
                <>
                  {' '}
                  <Link
                    to={`/crm/customers/${invoice.customerId}`}
                    className="font-medium underline"
                  >
                    Add an email address for {customer?.name ?? 'this customer'}
                  </Link>
                  .
                </>
              )}
          </Callout.Text>
        </Callout.Root>
      )}

      {shareLink?.active && shareLink.url && (
        <ShareLinkPanel
          url={shareLink.url}
          canWrite={canWrite}
          writeDisabledReason={writeDisabledReason}
          revoking={revokeShareLinkMutation.isPending}
          onRevoke={() => revokeShareLinkMutation.mutate()}
        />
      )}

      {/* Balance Summary Strip */}
      <MetricStrip
        items={[
          { label: 'Invoice Total', value: formatMoney(invoice.totalAmount, invoice.currencyCode) },
          {
            label: 'Paid to Date',
            value: formatMoney(paidAmount, invoice.currencyCode),
            detail:
              creditedAmount > 0
                ? `Credited: ${formatMoney(creditedAmount, invoice.currencyCode)}`
                : undefined,
            accent: paidAmount > 0 ? 'success' : 'default',
          },
          {
            label: 'Balance Due',
            value: formatMoney(balanceDue, invoice.currencyCode),
            accent: balanceDue > 0 && invoice.status === 'overdue' ? 'danger' : 'brand',
          },
          { label: 'Due Date', value: invoice.dueDate },
        ]}
      />

      {/* Document Sheet */}
      <div className="bf-card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--bf-border)] bg-[var(--bf-bg)]/60 px-6 py-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--bf-brand)]">
              Tax Invoice
            </p>
            <div className="mt-1 flex items-center gap-3">
              <h1 className="font-numeric text-2xl font-semibold text-[var(--bf-text)]">
                Invoice {invoiceNumber}
              </h1>
              <StatusBadge tone={STATUS_TONE[invoice.status]}>
                {formatReportLabel(invoice.status)}
              </StatusBadge>
            </div>
            <p className="mt-1.5 text-sm text-[var(--bf-text-secondary)]">
              Customer:{' '}
              {customer ? (
                <Link
                  to={`/crm/customers/${customer.id}`}
                  className="font-medium text-[var(--bf-brand)] hover:underline"
                >
                  {customer.name}
                </Link>
              ) : (
                '…'
              )}
              {invoice.status !== 'draft' && (
                <>
                  {' · '}
                  {invoice.emailedAt
                    ? `Emailed on ${formatUtcDate(invoice.emailedAt, businessTimezone)}`
                    : 'Not emailed yet'}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {invoice.pdfStorageKey && (
              <Button
                variant="outline"
                color="gray"
                onClick={() => pdfMutation.mutate()}
                disabled={pdfMutation.isPending}
              >
                {pdfMutation.isPending ? 'Preparing PDF...' : 'Download PDF'}
              </Button>
            )}
            {invoice.status !== 'draft' && canEmailInvoice && (
              <Button
                variant="outline"
                color="gray"
                onClick={() => sendMutation.mutate()}
                disabled={sendMutation.isPending || !canWrite || customerMissingEmail}
                title={emailDisabledReason}
              >
                {sendMutation.isPending
                  ? 'Emailing...'
                  : invoice.emailedAt
                    ? 'Email again'
                    : 'Email to customer'}
              </Button>
            )}
            {canShareInvoice && (
              <Button
                variant="outline"
                color="gray"
                onClick={() => {
                  if (!shareLink?.active) {
                    createShareLinkMutation.mutate()
                  }
                }}
                disabled={
                  createShareLinkMutation.isPending || (!shareLink?.active && !canWrite)
                }
                title={!shareLink?.active ? writeDisabledReason : undefined}
              >
                {createShareLinkMutation.isPending ? 'Creating link...' : 'Share link'}
              </Button>
            )}
            {canAcceptPayment && (
              <Button
                disabled={!canWrite}
                title={writeDisabledReason}
                onClick={openPaymentDrawer}
              >
                Record payment
              </Button>
            )}
            {invoice.status === 'draft' && (
              <>
                <Button
                  variant="outline"
                  color="gray"
                  disabled={!canWrite}
                  title={writeDisabledReason}
                  onClick={() => navigate(`/invoices/${invoice.id}/edit`)}
                >
                  Edit draft
                </Button>
                <Button
                  variant="soft"
                  onClick={() => setConfirmIssueOpen(true)}
                  disabled={issueMutation.isPending || !canWrite}
                  title={writeDisabledReason}
                >
                  {issueMutation.isPending ? 'Issuing...' : 'Issue'}
                </Button>
                <Button
                  onClick={() => sendMutation.mutate()}
                  disabled={sendMutation.isPending || !canWrite || customerMissingEmail}
                  title={emailDisabledReason}
                >
                  {sendMutation.isPending ? 'Emailing...' : 'Issue and email'}
                </Button>
              </>
            )}
            {invoice.status !== 'paid' && invoice.status !== 'void' && canVoidInvoices(myRole) && (
              <Button
                color="red"
                variant="soft"
                onClick={() => setConfirmVoidOpen(true)}
                disabled={voidMutation.isPending || !canWrite}
                title={writeDisabledReason}
              >
                Void invoice
              </Button>
            )}
          </div>
        </div>

        {canEmailInvoice && customerMissingEmail && customer && (
          <div className="border-b border-[var(--bf-border)] bg-amber-50/70 px-6 py-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
            Emailing is unavailable because {customer.name} has no email address on file.{' '}
            <Link
              to={`/crm/customers/${customer.id}`}
              className="font-medium underline"
            >
              Add an email address for {customer.name}
            </Link>
            .
          </div>
        )}

        <div className="p-6">
          {invoice.notes && (
            <p className="mb-6 rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-3.5 text-sm whitespace-pre-wrap text-[var(--bf-text-secondary)]">
              {invoice.notes}
            </p>
          )}

          <div className="overflow-x-auto rounded-lg border border-[var(--bf-border)]">
            <Table.Root>
              <Table.Header>
                <Table.Row className="bg-[var(--bf-bg)]/80">
                  <Table.ColumnHeaderCell>Item</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Qty</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Unit price</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Tax</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Line total</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {invoice.items.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell className="font-medium">{item.name}</Table.Cell>
                    <Table.Cell className="font-numeric">{item.quantity}</Table.Cell>
                    <Table.Cell className="font-numeric">
                      {formatMoney(item.unitPriceAmount, invoice.currencyCode)}
                    </Table.Cell>
                    <Table.Cell className="font-numeric text-[var(--bf-text-muted)]">
                      {item.taxRuleName
                        ? `${item.taxRuleName} (${fromRateBasisPoints(item.taxRateBasisPoints)}%)`
                        : '—'}
                    </Table.Cell>
                    <Table.Cell className="font-numeric font-medium">
                      {formatMoney(item.lineTotalAmount, invoice.currencyCode)}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </div>

          <div className="mt-6 flex flex-col items-end gap-1.5 text-sm text-[var(--bf-text-secondary)]">
            <div className="flex w-64 justify-between">
              <span>Subtotal</span>
              <span className="font-numeric">
                {formatMoney(invoice.subtotalAmount, invoice.currencyCode)}
              </span>
            </div>
            <div className="flex w-64 justify-between">
              <span>Tax</span>
              <span className="font-numeric">
                {formatMoney(invoice.taxTotalAmount, invoice.currencyCode)}
              </span>
            </div>
            <div className="mt-1 flex w-64 justify-between border-t border-[var(--bf-border)] pt-2 text-base font-semibold text-[var(--bf-text)]">
              <span>Total</span>
              <span className="font-numeric">
                {formatMoney(invoice.totalAmount, invoice.currencyCode)}
              </span>
            </div>
            {creditedAmount > 0 && (
              <div className="flex w-64 justify-between text-sm text-[var(--bf-text-secondary)]">
                <span>Credited</span>
                <span className="font-numeric">
                  -{formatMoney(creditedAmount, invoice.currencyCode)}
                </span>
              </div>
            )}
            {(creditedAmount > 0 || paidAmount > 0) && (
              <div className="flex w-64 justify-between text-sm font-semibold text-[var(--bf-text)]">
                <span>Balance due</span>
                <span className="font-numeric">
                  {formatMoney(balanceDue, invoice.currencyCode)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recorded Payments History */}
      <section className="bf-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Payments</h2>
          <Link to="/payments" className="text-xs font-medium text-[var(--bf-brand)] hover:underline">
            All payments →
          </Link>
        </div>
        {paymentSummary && paymentSummary.payments.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--bf-border)]">
            <Table.Root>
              <Table.Header>
                <Table.Row className="bg-[var(--bf-bg)]/80">
                  <Table.ColumnHeaderCell>Date</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Method</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Reference</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Amount</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {paymentSummary.payments.map((p) => (
                  <Table.Row key={p.id}>
                    <Table.Cell className="font-numeric text-xs">
                      {formatUtcDate(p.paidAt, organization?.timezone)}
                    </Table.Cell>
                    <Table.Cell>{PAYMENT_METHOD_LABELS[p.method]}</Table.Cell>
                    <Table.Cell className="font-numeric text-xs text-[var(--bf-text-muted)]">
                      {p.providerReference ?? '—'}
                    </Table.Cell>
                    <Table.Cell className="font-numeric font-medium">
                      {formatMoney(p.amount, p.currencyCode)}
                    </Table.Cell>
                    <Table.Cell>
                      <StatusBadge tone={p.status === 'completed' ? 'success' : 'danger'}>
                        {p.status}
                      </StatusBadge>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </div>
        ) : (
          <p className="mt-2 text-sm text-[var(--bf-text-muted)]">No payments recorded yet.</p>
        )}
      </section>

      {/* Credit notes */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
        <section className="bf-card p-6 md:col-span-7">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Credit notes</h2>
          {creditNotes && creditNotes.length > 0 ? (
            <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--bf-border)]">
              <Table.Root>
                <Table.Header>
                  <Table.Row className="bg-[var(--bf-bg)]/80">
                    <Table.ColumnHeaderCell>Number</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Amount</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>Reason</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {creditNotes.map((creditNote) => (
                    <Table.Row key={creditNote.id}>
                      <Table.Cell className="font-numeric font-medium">
                        CN-{String(creditNote.number).padStart(4, '0')}
                      </Table.Cell>
                      <Table.Cell className="font-numeric">
                        {formatMoney(creditNote.amount, creditNote.currencyCode)}
                      </Table.Cell>
                      <Table.Cell>{creditNote.reason}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Root>
            </div>
          ) : (
            <p className="mt-2 text-sm text-[var(--bf-text-muted)]">No credit notes yet.</p>
          )}
        </section>

        {canCreateCreditNotes(myRole) &&
          invoice.status !== 'draft' &&
          invoice.status !== 'void' &&
          balanceDue > 0 && (
            <form
              className="bf-card flex flex-col gap-4 p-6 md:col-span-5"
              onSubmit={handleSubmit((values) => creditNoteMutation.mutate(values))}
            >
              <h3 className="text-sm font-semibold text-[var(--bf-text)]">Issue a credit note</h3>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                Amount
                <TextField.Root
                  inputMode="decimal"
                  placeholder="0.00"
                  disabled={!canWrite}
                  {...register('amount')}
                />
                {errors.amount && (
                  <span className="text-xs font-normal text-[var(--bf-danger)]">
                    {errors.amount.message}
                  </span>
                )}
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                Reason
                <TextArea disabled={!canWrite} {...register('reason')} />
                {errors.reason && (
                  <span className="text-xs font-normal text-[var(--bf-danger)]">
                    {errors.reason.message}
                  </span>
                )}
              </label>
              <Button
                type="submit"
                disabled={creditNoteMutation.isPending || !canWrite}
                title={writeDisabledReason}
                className="w-fit"
              >
                {creditNoteMutation.isPending ? 'Issuing...' : 'Issue credit note'}
              </Button>
              {writeDisabledReason && (
                <p className="text-xs text-[var(--bf-text-muted)]">{writeDisabledReason}</p>
              )}
            </form>
          )}
      </div>

      {/* Record Payment Slide-Over */}
      <SlideOver
        open={paymentDrawerOpen}
        onClose={() => setPaymentDrawerOpen(false)}
        eyebrow={`Invoice ${invoiceNumber}`}
        title="Record payment"
        description={`Balance due: ${formatMoney(balanceDue, invoice.currencyCode)}. Partial payments are supported.`}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            recordPaymentMutation.mutate()
          }}
        >
          {recordPaymentMutation.isError && (
            <Callout.Root color="red">
              <Callout.Text>
                {recordPaymentMutation.error instanceof ApiError
                  ? recordPaymentMutation.error.message
                  : 'Could not record payment.'}
              </Callout.Text>
            </Callout.Root>
          )}
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Amount ({invoice.currencyCode})
            <TextField.Root
              inputMode="decimal"
              required
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Payment method
            <Select.Root
              value={paymentMethod}
              onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
            >
              <Select.Trigger />
              <Select.Content>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([val, label]) => (
                  <Select.Item key={val} value={val}>
                    {label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Reference (optional)
            <TextField.Root
              placeholder="e.g. WIRE-2026-019"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
            Notes (optional)
            <TextArea
              placeholder="Optional reconciliation notes..."
              value={paymentNotes}
              onChange={(e) => setPaymentNotes(e.target.value)}
            />
          </label>
          <div className="flex gap-2.5 pt-2">
            <Button
              type="submit"
              disabled={recordPaymentMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              {recordPaymentMutation.isPending ? 'Recording...' : 'Save payment'}
            </Button>
            <Button
              type="button"
              variant="outline"
              color="gray"
              onClick={() => setPaymentDrawerOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </SlideOver>

      <ConfirmDialog
        open={confirmIssueOpen}
        title={`Issue Invoice ${invoiceNumber}?`}
        description="Issuing this invoice generates its PDF and locks it so it can no longer be edited. No email will be sent."
        confirmLabel="Issue invoice"
        loading={issueMutation.isPending}
        onConfirm={() => issueMutation.mutate()}
        onCancel={() => setConfirmIssueOpen(false)}
      />

      <ConfirmDialog
        open={confirmVoidOpen}
        title={`Void Invoice ${invoiceNumber}?`}
        description="Voiding this invoice is permanent and writes an append-only entry to the financial audit log. You will not be able to un-void it."
        confirmLabel="Void invoice"
        destructive
        loading={voidMutation.isPending}
        onConfirm={() => voidMutation.mutate()}
        onCancel={() => setConfirmVoidOpen(false)}
      />
    </div>
  )
}
