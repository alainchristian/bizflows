import { zodResolver } from '@hookform/resolvers/zod'
import { Badge, Button, Callout, Table, TextArea, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { z } from 'zod'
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

const STATUS_COLOR: Record<InvoiceStatus, 'gray' | 'blue' | 'amber' | 'green' | 'red'> = {
  draft: 'gray',
  sent: 'blue',
  partially_paid: 'amber',
  paid: 'green',
  overdue: 'red',
  void: 'gray',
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
  const voidMutation = useMutation({ mutationFn: () => voidInvoice(id!), onSuccess: invalidate })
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
    return <p className="text-sm text-[var(--color-ink-muted)]">Loading...</p>
  }

  const invoiceNumber = `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-xs text-[var(--color-ink-muted)]">
        <Link to="/invoices" className="hover:text-[var(--color-ink)]">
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

      {/* Editorial document sheet */}
      <div className="overflow-hidden border-2 border-[var(--color-ink)] bg-[var(--color-surface)] shadow-[0_16px_40px_-30px_rgba(20,21,19,0.2)]">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-hairline)] bg-[var(--color-paper)]/60 px-6 py-5">
          <div>
            <p className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--color-ink-muted)]">
              Tax Invoice
            </p>
            <h1 className="font-numeric mt-0.5 text-2xl font-semibold text-[var(--color-ink)]">
              Invoice {invoiceNumber}
            </h1>
            <p className="mt-1 text-sm text-[var(--color-ink-secondary)]">
              Customer:{' '}
              <span className="font-medium text-[var(--color-ink)]">{customer?.name ?? '…'}</span> ·
              Due date: <span className="font-numeric">{invoice.dueDate}</span>
            </p>
          </div>
          <Badge size="2" color={STATUS_COLOR[invoice.status]}>
            {invoice.status}
          </Badge>
        </div>

        <div className="p-6">
          {invoice.notes && (
            <p className="mb-6 border border-[var(--color-hairline)] bg-[var(--color-paper)]/60 p-3.5 text-sm whitespace-pre-wrap text-[var(--color-ink-secondary)]">
              {invoice.notes}
            </p>
          )}

          <div className="overflow-x-auto border border-[var(--color-hairline)]">
            <Table.Root>
              <Table.Header>
                <Table.Row className="bg-[var(--color-paper)]/70">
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
                    <Table.Cell className="font-numeric text-[var(--color-ink-secondary)]">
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

          <div className="mt-6 flex flex-col items-end gap-1.5 text-sm text-[var(--color-ink-secondary)]">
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
            <div className="mt-1 flex w-64 justify-between border-t border-[var(--color-hairline)] pt-2 text-base font-semibold text-[var(--color-ink)]">
              <span>Total</span>
              <span className="font-numeric">
                {fromPriceAmount(invoice.totalAmount)} {invoice.currencyCode}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--color-hairline)] bg-[var(--color-paper)]/50 px-6 py-4">
          {invoice.status === 'draft' && (
            <Button onClick={() => sendMutation.mutate()} disabled={sendMutation.isPending}>
              {sendMutation.isPending ? 'Sending...' : 'Send to customer'}
            </Button>
          )}
          {invoice.status !== 'paid' && invoice.status !== 'void' && canVoidInvoices(myRole) && (
            <Button color="red" onClick={() => voidMutation.mutate()} disabled={voidMutation.isPending}>
              Void invoice
            </Button>
          )}
          {invoice.pdfStorageKey && (
            <Button variant="soft" onClick={() => pdfMutation.mutate()} disabled={pdfMutation.isPending}>
              {pdfMutation.isPending ? 'Preparing PDF...' : 'Download PDF'}
            </Button>
          )}
        </div>
      </div>

      {/* Credit notes section */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
        <section className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6 md:col-span-7">
          <h2 className="text-base font-semibold text-[var(--color-ink)]">Credit notes</h2>
          {creditNotes && creditNotes.length > 0 ? (
            <div className="mt-4 overflow-x-auto border border-[var(--color-hairline)]">
              <Table.Root>
                <Table.Header>
                  <Table.Row className="bg-[var(--color-paper)]/70">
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
            <p className="mt-2 text-sm text-[var(--color-ink-muted)]">No credit notes yet.</p>
          )}
        </section>

        {canCreateCreditNotes(myRole) && (
          <form
            className="flex flex-col gap-4 border border-[var(--color-ink)] bg-[var(--color-surface)] p-6 md:col-span-5"
            onSubmit={handleSubmit((values) => creditNoteMutation.mutate(values))}
          >
            <h3 className="text-base font-semibold text-[var(--color-ink)]">Issue a credit note</h3>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
              Amount
              <TextField.Root inputMode="decimal" placeholder="0.00" {...register('amount')} />
              {errors.amount && (
                <span className="text-xs font-normal text-red-600">{errors.amount.message}</span>
              )}
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
              Reason
              <TextArea {...register('reason')} />
              {errors.reason && (
                <span className="text-xs font-normal text-red-600">{errors.reason.message}</span>
              )}
            </label>
            <Button type="submit" disabled={creditNoteMutation.isPending} className="w-fit">
              {creditNoteMutation.isPending ? 'Issuing...' : 'Issue credit note'}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
