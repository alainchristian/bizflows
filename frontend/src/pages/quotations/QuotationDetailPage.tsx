import { Badge, Button, Callout, Table } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getCustomer } from '../../features/crm/api.ts'
import { fromPriceAmount } from '../../features/catalog/schemas.ts'
import { convertQuotationToInvoice } from '../../features/invoicing/api.ts'
import { fromRateBasisPoints } from '../../features/tax/schemas.ts'
import {
  acceptQuotation,
  expireQuotation,
  getQuotation,
  getQuotationPdfUrl,
  rejectQuotation,
  sendQuotation,
  type QuotationStatus,
} from '../../features/quotations/api.ts'
import { ApiError } from '../../lib/api.ts'

const STATUS_COLOR: Record<QuotationStatus, 'gray' | 'blue' | 'green' | 'red' | 'amber'> = {
  draft: 'gray',
  sent: 'blue',
  accepted: 'green',
  rejected: 'red',
  expired: 'amber',
}

export function QuotationDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data: quotation, isLoading } = useQuery({
    queryKey: ['quotations', id],
    queryFn: () => getQuotation(id!),
    enabled: !!id,
  })

  const { data: customer } = useQuery({
    queryKey: ['crm', 'customers', quotation?.customerId],
    queryFn: () => getCustomer(quotation!.customerId),
    enabled: !!quotation?.customerId,
  })

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['quotations', id] })

  const sendMutation = useMutation({ mutationFn: () => sendQuotation(id!), onSuccess: invalidate })
  const acceptMutation = useMutation({ mutationFn: () => acceptQuotation(id!), onSuccess: invalidate })
  const rejectMutation = useMutation({ mutationFn: () => rejectQuotation(id!), onSuccess: invalidate })
  const expireMutation = useMutation({ mutationFn: () => expireQuotation(id!), onSuccess: invalidate })

  const pdfMutation = useMutation({
    mutationFn: () => getQuotationPdfUrl(id!),
    onSuccess: ({ url }) => window.open(url, '_blank', 'noopener,noreferrer'),
  })

  const convertMutation = useMutation({
    mutationFn: () => convertQuotationToInvoice(id!),
    onSuccess: (invoice) => navigate(`/invoices/${invoice.id}`),
  })

  const activeMutation = [
    sendMutation,
    acceptMutation,
    rejectMutation,
    expireMutation,
    convertMutation,
  ].find((m) => m.isError)

  if (isLoading || !quotation) {
    return <p className="text-sm text-[var(--color-ink-muted)]">Loading...</p>
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-xs text-[var(--color-ink-muted)]">
        <Link to="/quotations" className="hover:text-[var(--color-ink)]">
          ← Quotations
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
              Quotation
            </p>
            <h1 className="font-numeric mt-0.5 text-2xl font-semibold text-[var(--color-ink)]">
              Quotation Q-{String(quotation.number).padStart(4, '0')}
            </h1>
            <p className="mt-1 text-sm text-[var(--color-ink-secondary)]">
              Customer: <span className="font-medium text-[var(--color-ink)]">{customer?.name ?? '…'}</span>
              {quotation.validUntil ? ` · Valid until ${quotation.validUntil}` : ''}
            </p>
          </div>
          <Badge size="2" color={STATUS_COLOR[quotation.status]}>
            {quotation.status}
          </Badge>
        </div>

        <div className="p-6">
          {quotation.notes && (
            <p className="mb-6 border border-[var(--color-hairline)] bg-[var(--color-paper)]/60 p-3.5 text-sm whitespace-pre-wrap text-[var(--color-ink-secondary)]">
              {quotation.notes}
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
                {quotation.items.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell className="font-medium">{item.name}</Table.Cell>
                    <Table.Cell className="font-numeric">{item.quantity}</Table.Cell>
                    <Table.Cell className="font-numeric">
                      {fromPriceAmount(item.unitPriceAmount)} {quotation.currencyCode}
                    </Table.Cell>
                    <Table.Cell className="font-numeric text-[var(--color-ink-secondary)]">
                      {item.taxRuleName
                        ? `${item.taxRuleName} (${fromRateBasisPoints(item.taxRateBasisPoints)}%)`
                        : '—'}
                    </Table.Cell>
                    <Table.Cell className="font-numeric font-medium">
                      {fromPriceAmount(item.lineTotalAmount)} {quotation.currencyCode}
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
                {fromPriceAmount(quotation.subtotalAmount)} {quotation.currencyCode}
              </span>
            </div>
            <div className="flex w-64 justify-between">
              <span>Tax</span>
              <span className="font-numeric">
                {fromPriceAmount(quotation.taxTotalAmount)} {quotation.currencyCode}
              </span>
            </div>
            <div className="mt-1 flex w-64 justify-between border-t border-[var(--color-hairline)] pt-2 text-base font-semibold text-[var(--color-ink)]">
              <span>Total</span>
              <span className="font-numeric">
                {fromPriceAmount(quotation.totalAmount)} {quotation.currencyCode}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--color-hairline)] bg-[var(--color-paper)]/50 px-6 py-4">
          {quotation.status === 'draft' && (
            <Button onClick={() => sendMutation.mutate()} disabled={sendMutation.isPending}>
              {sendMutation.isPending ? 'Sending...' : 'Send to customer'}
            </Button>
          )}
          {quotation.status === 'sent' && (
            <>
              <Button color="green" onClick={() => acceptMutation.mutate()} disabled={acceptMutation.isPending}>
                Mark accepted
              </Button>
              <Button color="red" onClick={() => rejectMutation.mutate()} disabled={rejectMutation.isPending}>
                Mark rejected
              </Button>
              <Button
                variant="soft"
                color="amber"
                onClick={() => expireMutation.mutate()}
                disabled={expireMutation.isPending}
              >
                Mark expired
              </Button>
            </>
          )}
          {quotation.pdfStorageKey && (
            <Button variant="soft" onClick={() => pdfMutation.mutate()} disabled={pdfMutation.isPending}>
              {pdfMutation.isPending ? 'Preparing PDF...' : 'Download PDF'}
            </Button>
          )}
          {quotation.status === 'accepted' && (
            <Button
              variant="soft"
              color="jade"
              onClick={() => convertMutation.mutate()}
              disabled={convertMutation.isPending}
            >
              {convertMutation.isPending ? 'Converting...' : 'Convert to invoice'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
