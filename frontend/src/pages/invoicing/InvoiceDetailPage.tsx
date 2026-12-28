import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, Table, TextArea, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'
import { fromPriceAmount } from '../../features/catalog/schemas.ts'
import { getCustomer } from '../../features/crm/api.ts'
import {
  createCreditNote,
  getInvoice,
  getInvoicePdfUrl,
  listCreditNotes,
  sendInvoice,
  voidInvoice,
  type InvoiceStatus,
} from '../../features/invoicing/api.ts'
import { canCreateCreditNotes, canVoidInvoices } from '../../features/invoicing/schemas.ts'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { fromRateBasisPoints } from '../../features/tax/schemas.ts'
import { ApiError } from '../../lib/api.ts'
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
  amount: z
    .string()
    .min(1, 'Required')
    .refine((value) => !Number.isNaN(Number(value)) && Number(value) > 0, {
      message: 'Enter a valid, positive amount',
    }),
  reason: z.string().min(1, 'Reason is required'),
})
type CreditNoteFormValues = z.infer<typeof creditNoteFormSchema>

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false)

  const { data: invoice, isLoading } = useQuery({
    queryKey: ['invoices', id],
    queryFn: () => getInvoice(id!),
    enabled: !!id,
  })
  const { data: customer } = useQuery({
    queryKey: ['crm', 'customers', invoice?.customerId],
    queryFn: () => getCustomer(invoice!.customerId),
    enabled: !!invoice?.customerId,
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

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['invoices', id] })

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
    mutationFn: (values: CreditNoteFormValues) =>
      createCreditNote(id!, {
        amount: Math.round(Number(values.amount) * 100),
        reason: values.reason,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices', id, 'credit-notes'] })
      reset()
    },
  })

  const activeMutation = [sendMutation, voidMutation, creditNoteMutation].find((m) => m.isError)

  if (isLoading || !invoice) {
    return <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>
  }

  const invoiceNumber = `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-xs text-[var(--bf-text-muted)]">
        <Link to="/invoices" className="hover:text-[var(--bf-text)]">
          ← Invoices
        </Link>
      </div>

      {activeMutation?.isError && (
        <Callout.Root color="red">
          <Callout.Text>
            {activeMutation.error instanceof ApiError
              ? activeMutation.error.message
              : 'Something went wrong. Please try again.'}
          </Callout.Text>
        </Callout.Root>
      )}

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
              <StatusBadge tone={STATUS_TONE[invoice.status]}>{invoice.status}</StatusBadge>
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
              )}{' '}
              · Due date: <span className="font-numeric">{invoice.dueDate}</span>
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
            {invoice.status === 'draft' && (
              <Button onClick={() => sendMutation.mutate()} disabled={sendMutation.isPending}>
                {sendMutation.isPending ? 'Sending...' : 'Send to customer'}
              </Button>
            )}
            {invoice.status !== 'paid' && invoice.status !== 'void' && canVoidInvoices(myRole) && (
              <Button
                color="red"
                variant="soft"
                onClick={() => setConfirmVoidOpen(true)}
                disabled={voidMutation.isPending}
              >
                Void invoice
              </Button>
            )}
          </div>
        </div>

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
                      {fromPriceAmount(item.unitPriceAmount)} {invoice.currencyCode}
                    </Table.Cell>
                    <Table.Cell className="font-numeric text-[var(--bf-text-muted)]">
                      {item.taxRuleName
                        ? `${item.taxRuleName} (${fromRateBasisPoints(item.taxRateBasisPoints)}%)`
                        : '—'}
                    </Table.Cell>
                    <Table.Cell className="font-numeric font-medium">
                      {fromPriceAmount(item.lineTotalAmount)} {invoice.currencyCode}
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
                {fromPriceAmount(invoice.subtotalAmount)} {invoice.currencyCode}
              </span>
            </div>
            <div className="flex w-64 justify-between">
              <span>Tax</span>
              <span className="font-numeric">
                {fromPriceAmount(invoice.taxTotalAmount)} {invoice.currencyCode}
              </span>
            </div>
            <div className="mt-1 flex w-64 justify-between border-t border-[var(--bf-border)] pt-2 text-base font-semibold text-[var(--bf-text)]">
              <span>Total</span>
              <span className="font-numeric">
                {fromPriceAmount(invoice.totalAmount)} {invoice.currencyCode}
              </span>
            </div>
          </div>
        </div>
      </div>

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
                        {fromPriceAmount(creditNote.amount)} {creditNote.currencyCode}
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

        {canCreateCreditNotes(myRole) && (
          <form
            className="bf-card flex flex-col gap-4 p-6 md:col-span-5"
            onSubmit={handleSubmit((values) => creditNoteMutation.mutate(values))}
          >
            <h3 className="text-sm font-semibold text-[var(--bf-text)]">Issue a credit note</h3>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
              Amount
              <TextField.Root inputMode="decimal" placeholder="0.00" {...register('amount')} />
              {errors.amount && (
                <span className="text-xs font-normal text-[var(--bf-danger)]">
                  {errors.amount.message}
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
              Reason
              <TextArea {...register('reason')} />
              {errors.reason && (
                <span className="text-xs font-normal text-[var(--bf-danger)]">
                  {errors.reason.message}
                </span>
              )}
            </label>
            <Button type="submit" disabled={creditNoteMutation.isPending} className="w-fit">
              {creditNoteMutation.isPending ? 'Issuing...' : 'Issue credit note'}
            </Button>
          </form>
        )}
      </div>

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
