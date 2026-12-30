import { Button, Callout, Table } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiErrorMessage } from '../../components/ApiErrorMessage.tsx'
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx'
import { ShareLinkPanel } from '../../components/ShareLinkPanel.tsx'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'
import { getCustomer } from '../../features/crm/api.ts'
import {
  createQuotationShareLink,
  getQuotationShareLink,
  revokeQuotationShareLink,
} from '../../features/document-sharing/api.ts'
import { convertQuotationToInvoice } from '../../features/invoicing/api.ts'
import { getCurrentOrganization } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import {
  acceptQuotation,
  expireQuotation,
  getQuotation,
  getQuotationPdfUrl,
  issueQuotation,
  rejectQuotation,
  sendQuotation,
  type QuotationStatus,
} from '../../features/quotations/api.ts'
import { fromRateBasisPoints } from '../../features/tax/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { formatMoney } from '../../lib/intl.ts'
import { formatReportLabel, formatUtcDate, formatUtcDateTime } from '../../lib/report-money.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_TONE: Record<QuotationStatus, StatusTone> = {
  draft: 'neutral',
  sent: 'brand',
  accepted: 'success',
  rejected: 'danger',
  expired: 'warning',
}

export function QuotationDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [confirmIssueOpen, setConfirmIssueOpen] = useState(false)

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
  const { data: organization } = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const { data: shareLink } = useQuery({
    queryKey: ['quotations', id, 'share-link'],
    queryFn: () => getQuotationShareLink(id!),
    enabled: Boolean(id && quotation && quotation.status !== 'draft'),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['quotations', id] })
    queryClient.invalidateQueries({ queryKey: ['quotations'] })
  }

  const issueMutation = useMutation({
    mutationFn: () => issueQuotation(id!),
    onSuccess: () => {
      setConfirmIssueOpen(false)
      invalidate()
    },
  })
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
  const createShareLinkMutation = useMutation({
    mutationFn: () => createQuotationShareLink(id!),
    onSuccess: (data) => {
      queryClient.setQueryData(['quotations', id, 'share-link'], data)
    },
  })
  const revokeShareLinkMutation = useMutation({
    mutationFn: () => revokeQuotationShareLink(id!),
    onSuccess: (data) => {
      queryClient.setQueryData(['quotations', id, 'share-link'], data)
    },
  })

  const activeMutation = [
    issueMutation,
    sendMutation,
    acceptMutation,
    rejectMutation,
    expireMutation,
    convertMutation,
    createShareLinkMutation,
    revokeShareLinkMutation,
  ].find((m) => m.isError)

  if (isLoading || !quotation) {
    return <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>
  }

  const quoteNumber = `Q-${String(quotation.number).padStart(4, '0')}`
  const canShareQuotation = quotation.status !== 'draft'
  const canEmailQuotation = quotation.status === 'draft' || quotation.status === 'sent'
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
        <Link to="/quotations" className="hover:text-[var(--bf-text)]">
          ← Quotations
        </Link>
      </div>

      {activeMutation?.isError && (
        <Callout.Root color="red" role="alert">
          <Callout.Text>
            <ApiErrorMessage error={activeMutation.error} />
            {activeMutation === sendMutation &&
              activeMutation.error instanceof ApiError &&
              /no email/i.test(activeMutation.error.message) && (
                <>
                  {' '}
                  <Link
                    to={`/crm/customers/${quotation.customerId}`}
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

      <div className="bf-card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--bf-border)] bg-[var(--bf-bg)]/60 px-6 py-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--bf-brand)]">
              Quotation
            </p>
            <div className="mt-1 flex items-center gap-3">
              <h1 className="font-numeric text-2xl font-semibold text-[var(--bf-text)]">
                Quotation {quoteNumber}
              </h1>
              <StatusBadge tone={STATUS_TONE[quotation.status]}>
                {formatReportLabel(quotation.status)}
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
              {quotation.validUntil ? ` · Valid until ${quotation.validUntil}` : ''}
              {quotation.status !== 'draft' && (
                <>
                  {' · '}
                  {quotation.emailedAt
                    ? `Emailed on ${formatUtcDate(quotation.emailedAt, businessTimezone)}`
                    : 'Not emailed yet'}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {quotation.pdfStorageKey && (
              <Button
                variant="outline"
                color="gray"
                onClick={() => pdfMutation.mutate()}
                disabled={pdfMutation.isPending}
              >
                {pdfMutation.isPending ? 'Preparing PDF...' : 'Download PDF'}
              </Button>
            )}
            {canShareQuotation && !shareLink?.active && (
              <Button
                variant="outline"
                color="gray"
                onClick={() => createShareLinkMutation.mutate()}
                disabled={createShareLinkMutation.isPending || !canWrite}
                title={writeDisabledReason}
              >
                {createShareLinkMutation.isPending ? 'Creating link...' : 'Share link'}
              </Button>
            )}
            {quotation.status === 'sent' && (
              <Button
                variant="outline"
                color="gray"
                onClick={() => sendMutation.mutate()}
                disabled={sendMutation.isPending || !canWrite || customerMissingEmail}
                title={emailDisabledReason}
              >
                {sendMutation.isPending
                  ? 'Emailing...'
                  : quotation.emailedAt
                    ? 'Email again'
                    : 'Email to customer'}
              </Button>
            )}
            {quotation.status === 'draft' && (
              <>
                <Button
                  variant="outline"
                  color="gray"
                  disabled={!canWrite}
                  title={writeDisabledReason}
                  onClick={() => navigate(`/quotations/${quotation.id}/edit`)}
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
            {quotation.status === 'accepted' && (
              <Button
                onClick={() => convertMutation.mutate()}
                disabled={convertMutation.isPending || !canWrite}
                title={writeDisabledReason}
              >
                {convertMutation.isPending ? 'Converting...' : 'Convert to invoice'}
              </Button>
            )}
          </div>
        </div>

        {canEmailQuotation && customerMissingEmail && customer && (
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

        {(quotation.status === 'accepted' || quotation.status === 'rejected') && (
          <div
            className="border-b border-[var(--bf-border)] bg-[var(--bf-bg)]/50 px-6 py-3 text-sm text-[var(--bf-text-secondary)]"
            data-testid="quotation-response-summary"
          >
            {(() => {
              const verb = quotation.status === 'accepted' ? 'Accepted' : 'Declined'
              const when = quotation.respondedAt
                ? formatUtcDateTime(quotation.respondedAt, businessTimezone)
                : null
              if (quotation.responseSource === 'share_link') {
                return (
                  <>
                    <p>
                      {verb} by{' '}
                      <span className="font-medium text-[var(--bf-text)]">
                        {quotation.responderName ?? 'customer'}
                      </span>{' '}
                      via share link{when ? ` on ${when}` : ''}.
                    </p>
                    {quotation.status === 'rejected' && quotation.responseReason && (
                      <p className="mt-1 text-xs text-[var(--bf-text-muted)]">
                        Reason: {quotation.responseReason}
                      </p>
                    )}
                  </>
                )
              }
              if (quotation.responseSource === 'staff') {
                return (
                  <p>
                    {verb} (recorded by staff){when ? ` on ${when}` : ''}.
                  </p>
                )
              }
              return <p>{when ? `${verb} on ${when}.` : `${verb}.`}</p>
            })()}
          </div>
        )}

        <div className="p-6">
          {quotation.notes && (
            <p className="mb-6 rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-3.5 text-sm whitespace-pre-wrap text-[var(--bf-text-secondary)]">
              {quotation.notes}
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
                {quotation.items.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell className="font-medium">{item.name}</Table.Cell>
                    <Table.Cell className="font-numeric">{item.quantity}</Table.Cell>
                    <Table.Cell className="font-numeric">
                      {formatMoney(item.unitPriceAmount, quotation.currencyCode)}
                    </Table.Cell>
                    <Table.Cell className="font-numeric text-[var(--bf-text-muted)]">
                      {item.taxRuleName
                        ? `${item.taxRuleName} (${fromRateBasisPoints(item.taxRateBasisPoints)}%)`
                        : '—'}
                    </Table.Cell>
                    <Table.Cell className="font-numeric font-medium">
                      {formatMoney(item.lineTotalAmount, quotation.currencyCode)}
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
                {formatMoney(quotation.subtotalAmount, quotation.currencyCode)}
              </span>
            </div>
            <div className="flex w-64 justify-between">
              <span>Tax</span>
              <span className="font-numeric">
                {formatMoney(quotation.taxTotalAmount, quotation.currencyCode)}
              </span>
            </div>
            <div className="mt-1 flex w-64 justify-between border-t border-[var(--bf-border)] pt-2 text-base font-semibold text-[var(--bf-text)]">
              <span>Total</span>
              <span className="font-numeric">
                {formatMoney(quotation.totalAmount, quotation.currencyCode)}
              </span>
            </div>
          </div>
        </div>

        {quotation.status === 'sent' && (
          <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--bf-border)] bg-[var(--bf-bg)]/50 px-6 py-4">
            <Button
              color="green"
              onClick={() => acceptMutation.mutate()}
              disabled={acceptMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              Mark accepted
            </Button>
            <Button
              color="red"
              variant="soft"
              onClick={() => rejectMutation.mutate()}
              disabled={rejectMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              Mark rejected
            </Button>
            <Button
              variant="soft"
              color="amber"
              onClick={() => expireMutation.mutate()}
              disabled={expireMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              Mark expired
            </Button>
            {writeDisabledReason && (
              <span className="text-xs text-[var(--bf-text-muted)]">{writeDisabledReason}</span>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmIssueOpen}
        title={`Issue Quotation ${quoteNumber}?`}
        description="Issuing this quotation generates its PDF and locks it so it can no longer be edited. No email will be sent."
        confirmLabel="Issue quotation"
        loading={issueMutation.isPending}
        onConfirm={() => issueMutation.mutate()}
        onCancel={() => setConfirmIssueOpen(false)}
      />
    </div>
  )
}
