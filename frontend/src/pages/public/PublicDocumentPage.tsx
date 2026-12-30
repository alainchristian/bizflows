import { Button, Callout, Dialog, TextField, Theme } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'
import {
  acceptPublicQuotation,
  declinePublicQuotation,
  downloadPublicDocumentPdf,
  getPublicDocument,
  type PublicDocument,
} from '../../features/document-sharing/api.ts'
import { ApiError } from '../../lib/api.ts'
import { useDeviceColorScheme } from '../../lib/device-theme.ts'
import { formatMoney } from '../../lib/intl.ts'
import { formatReportLabel } from '../../lib/report-money.ts'
import { useThemeStore } from '../../stores/theme-store.ts'

function getStatusDisplay(doc: PublicDocument): { label: string; tone: StatusTone } {
  if (doc.status === 'void') {
    return { label: 'Cancelled', tone: 'neutral' }
  }
  if (doc.status === 'rejected') {
    return { label: 'Declined', tone: 'danger' }
  }
  const label = formatReportLabel(doc.status)
  switch (doc.status) {
    case 'sent':
      return { label, tone: 'brand' }
    case 'partially_paid':
    case 'expired':
      return { label, tone: 'warning' }
    case 'paid':
    case 'accepted':
      return { label, tone: 'success' }
    case 'overdue':
      return { label, tone: 'danger' }
    default:
      return { label, tone: 'neutral' }
  }
}

const EDGE_UNICODE_SPACES_RE = /^[\p{Zs}\u200B\uFEFF]+|[\p{Zs}\u200B\uFEFF]+$/gu
const LETTER_OR_NUMBER_RE = /[\p{L}\p{N}]/gu

function trimUnicodeSpaces(value: string): string {
  return value.replace(EDGE_UNICODE_SPACES_RE, '')
}

function hasForbiddenPlainTextChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0x80 && code <= 0x9f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0
      if (next < 0xdc00 || next > 0xdfff) return true
      i += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

function hasAtLeastTwoLettersOrNumbers(value: string): boolean {
  return (value.match(LETTER_OR_NUMBER_RE)?.length ?? 0) >= 2
}

export function PublicDocumentPage() {
  const { token } = useParams<{ token: string }>()
  const queryClient = useQueryClient()
  const deviceMode = useDeviceColorScheme()

  const [dialogAction, setDialogAction] = useState<'accept' | 'decline' | null>(null)
  const [responderName, setResponderName] = useState('')
  const [declineReason, setDeclineReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [conflictMessage, setConflictMessage] = useState<string | null>(null)
  const [notFoundAfterSubmit, setNotFoundAfterSubmit] = useState(false)

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', deviceMode === 'dark')
    return () => {
      const appMode = useThemeStore.getState().mode
      root.classList.toggle('dark', appMode === 'dark')
    }
  }, [deviceMode])

  const {
    data: doc,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['public-document', token],
    queryFn: () => getPublicDocument(token!),
    enabled: Boolean(token),
    retry: false,
  })

  const downloadMutation = useMutation({
    mutationFn: async () => {
      if (!token || !doc) {
        throw new Error('Document is unavailable')
      }
      const fallback = `${doc.documentNumber}.pdf`
      const { blob, filename } = await downloadPublicDocumentPdf(token, fallback)
      const objectUrl = URL.createObjectURL(blob)
      try {
        const anchor = document.createElement('a')
        anchor.href = objectUrl
        anchor.download = filename
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
    },
  })

  const respondMutation = useMutation({
    mutationFn: async ({
      action,
      name,
      reason,
    }: {
      action: 'accept' | 'decline'
      name: string
      reason?: string
    }) => {
      if (!token) throw new Error('Missing share token')
      return action === 'accept'
        ? acceptPublicQuotation(token, name)
        : declinePublicQuotation(token, name, reason)
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['public-document', token], updated)
      setDialogAction(null)
      setResponderName('')
      setDeclineReason('')
      setFormError(null)
      setConflictMessage(null)
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 404) {
        setDialogAction(null)
        setFormError(null)
        setNotFoundAfterSubmit(true)
      } else if (err instanceof ApiError && err.status === 409) {
        setDialogAction(null)
        setFormError(null)
        setConflictMessage(err.message || 'This quotation could not be answered.')
        void queryClient.invalidateQueries({ queryKey: ['public-document', token] })
      } else {
        setFormError(
          err instanceof ApiError ? err.message : 'Could not submit your response. Please try again.',
        )
      }
    },
  })

  const openResponseDialog = (action: 'accept' | 'decline') => {
    setFormError(null)
    setConflictMessage(null)
    setResponderName('')
    setDeclineReason('')
    setDialogAction(action)
  }

  const handleResponseSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!dialogAction || respondMutation.isPending) return

    const trimmedName = trimUnicodeSpaces(responderName)
    if (
      trimmedName.length < 2 ||
      trimmedName.length > 100 ||
      !hasAtLeastTwoLettersOrNumbers(trimmedName)
    ) {
      setFormError('Please enter your name (at least 2 letters or numbers, up to 100 characters).')
      return
    }
    if (hasForbiddenPlainTextChars(trimmedName)) {
      setFormError('Your name must contain plain text only.')
      return
    }

    const trimmedReason = trimUnicodeSpaces(declineReason)
    if (dialogAction === 'decline') {
      if (trimmedReason.length > 500) {
        setFormError('Reason must be 500 characters or fewer.')
        return
      }
      if (trimmedReason.length > 0 && hasForbiddenPlainTextChars(trimmedReason)) {
        setFormError('Reason must contain plain text only.')
        return
      }
    }

    setFormError(null)
    respondMutation.mutate({
      action: dialogAction,
      name: trimmedName,
      reason: dialogAction === 'decline' && trimmedReason.length > 0 ? trimmedReason : undefined,
    })
  }

  const renderShell = (content: React.ReactNode) => (
    <Theme
      appearance={deviceMode}
      accentColor="blue"
      grayColor="slate"
      radius="medium"
      scaling="100%"
      className={deviceMode === 'dark' ? 'dark' : undefined}
    >
      <main className="min-h-screen bg-[var(--bf-bg)] px-4 py-6 text-[var(--bf-text)] sm:px-6 sm:py-10">
        <div className="mx-auto max-w-xl space-y-4">{content}</div>
      </main>
    </Theme>
  )

  if (isLoading) {
    return renderShell(
      <div className="bf-card p-6 text-center text-sm text-[var(--bf-text-muted)]">
        Loading document...
      </div>,
    )
  }

  if (notFoundAfterSubmit || error || !doc) {
    const isRateLimited = !notFoundAfterSubmit && error instanceof ApiError && error.status === 429
    return renderShell(
      <div className="bf-card p-6 sm:p-8">
        <h1 className="text-lg font-semibold text-[var(--bf-text)]">
          {isRateLimited ? 'Too many requests' : 'Document not found'}
        </h1>
        <p className="mt-2 text-sm text-[var(--bf-text-secondary)]">
          {isRateLimited
            ? 'Please wait a minute and try again.'
            : 'This link is invalid or no longer available.'}
        </p>
      </div>,
    )
  }

  const isInvoice = doc.documentType === 'invoice'
  const isVoidInvoice = isInvoice && doc.status === 'void'
  const isQuotation = doc.documentType === 'quotation'
  const statusDisplay = getStatusDisplay(doc)
  const typeLabel = isInvoice ? 'Invoice' : 'Quotation'
  const formattedTotal = formatMoney(doc.totalAmount, doc.currency)

  return renderShell(
    <>
      <article className="bf-card overflow-hidden">
        <header className="border-b border-[var(--bf-border)] bg-[var(--bf-bg)]/60 px-5 py-5 sm:px-6">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
            {doc.businessName}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-numeric text-xl font-semibold text-[var(--bf-text)] sm:text-2xl">
              {typeLabel} {doc.documentNumber}
            </h1>
            <StatusBadge tone={statusDisplay.tone}>{statusDisplay.label}</StatusBadge>
          </div>
        </header>

        <div className="space-y-5 p-5 sm:p-6">
          {isVoidInvoice && (
            <Callout.Root color="gray" role="status">
              <Callout.Text>
                This invoice has been cancelled. No payment is due and the PDF is no longer
                available.
              </Callout.Text>
            </Callout.Root>
          )}

          {conflictMessage && (
            <Callout.Root color="amber" role="alert">
              <Callout.Text>{conflictMessage}</Callout.Text>
            </Callout.Root>
          )}

          {isQuotation && doc.responseOutcome && (
            <Callout.Root
              color={doc.responseOutcome === 'accepted' ? 'green' : 'red'}
              role="status"
            >
              <Callout.Text>
                Quotation {doc.responseOutcome === 'accepted' ? 'accepted' : 'declined'}
                {doc.respondedAt ? ` on ${doc.respondedAt}` : ''}.
              </Callout.Text>
            </Callout.Root>
          )}

          {isQuotation &&
            !doc.responseOutcome &&
            !doc.canRespond &&
            (doc.status === 'sent' || doc.status === 'expired') && (
              <Callout.Root color="gray" role="status">
                <Callout.Text>
                  This quotation is no longer open for a response. Please contact {doc.businessName}
                  .
                </Callout.Text>
              </Callout.Root>
            )}

          {downloadMutation.isError && (
            <Callout.Root color="red" role="alert">
              <Callout.Text>
                {downloadMutation.error instanceof ApiError
                  ? downloadMutation.error.message
                  : 'Could not download PDF. Please try again.'}
              </Callout.Text>
            </Callout.Root>
          )}

          <dl className="divide-y divide-[var(--bf-border)] text-sm">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-[var(--bf-text-muted)]">Customer</dt>
              <dd className="text-right font-medium text-[var(--bf-text)]">{doc.customerName}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-[var(--bf-text-muted)]">Issue date</dt>
              <dd className="font-numeric text-right text-[var(--bf-text)]">{doc.issueDate}</dd>
            </div>
            {isInvoice ? (
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-[var(--bf-text-muted)]">Due date</dt>
                <dd className="font-numeric text-right text-[var(--bf-text)]">{doc.dueDate}</dd>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-[var(--bf-text-muted)]">Valid until</dt>
                <dd className="font-numeric text-right text-[var(--bf-text)]">
                  {doc.validUntil ?? '—'}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-[var(--bf-text-muted)]">Currency</dt>
              <dd className="font-numeric text-right text-[var(--bf-text)]">{doc.currency}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-[var(--bf-text-muted)]">Total</dt>
              <dd className="font-numeric text-right font-semibold text-[var(--bf-text)]">
                {formattedTotal}
              </dd>
            </div>

            {isInvoice && !isVoidInvoice && (
              <>
                <div className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-[var(--bf-text-muted)]">Paid</dt>
                  <dd className="font-numeric text-right text-[var(--bf-text)]">
                    {formatMoney(doc.paidAmount, doc.currency)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-[var(--bf-text-muted)]">Credited</dt>
                  <dd className="font-numeric text-right text-[var(--bf-text)]">
                    {formatMoney(doc.creditedAmount, doc.currency)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 pt-3">
                  <dt className="font-semibold text-[var(--bf-text)]">Balance due</dt>
                  <dd className="font-numeric text-right text-base font-semibold text-[var(--bf-text)]">
                    {formatMoney(doc.balanceDue, doc.currency)}
                  </dd>
                </div>
              </>
            )}
          </dl>

          {!isVoidInvoice && (
            <div className="flex flex-col gap-2.5 pt-2 sm:flex-row sm:flex-wrap sm:items-center">
              {isQuotation && doc.canRespond && (
                <>
                  <Button
                    size="3"
                    color="green"
                    className="w-full sm:w-auto"
                    onClick={() => openResponseDialog('accept')}
                    disabled={respondMutation.isPending}
                  >
                    Accept
                  </Button>
                  <Button
                    size="3"
                    color="red"
                    variant="soft"
                    className="w-full sm:w-auto"
                    onClick={() => openResponseDialog('decline')}
                    disabled={respondMutation.isPending}
                  >
                    Decline
                  </Button>
                </>
              )}
              <Button
                size="3"
                variant={isQuotation && doc.canRespond ? 'outline' : 'solid'}
                color={isQuotation && doc.canRespond ? 'gray' : undefined}
                className="w-full sm:w-auto"
                onClick={() => downloadMutation.mutate()}
                disabled={downloadMutation.isPending}
              >
                {downloadMutation.isPending ? 'Downloading PDF...' : 'Download PDF'}
              </Button>
            </div>
          )}
        </div>
      </article>

      {isQuotation && (
        <Dialog.Root
          open={dialogAction !== null}
          onOpenChange={(open) => {
            if (!open && !respondMutation.isPending) {
              setDialogAction(null)
              setFormError(null)
            }
          }}
        >
          <Dialog.Content maxWidth="440px">
            <Dialog.Title>
              {dialogAction === 'accept'
                ? `Accept quotation ${doc.documentNumber}`
                : `Decline quotation ${doc.documentNumber}`}
            </Dialog.Title>
            <Dialog.Description size="2" mb="3">
              Quotation {doc.documentNumber} · Total {formattedTotal}. This answer cannot be changed
              once submitted.
            </Dialog.Description>

            <form className="flex flex-col gap-3.5" onSubmit={handleResponseSubmit} noValidate>
              {formError && (
                <Callout.Root color="red" role="alert">
                  <Callout.Text>{formError}</Callout.Text>
                </Callout.Root>
              )}

              <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                Your name
                <TextField.Root
                  name="responderName"
                  required
                  minLength={2}
                  maxLength={100}
                  autoFocus
                  placeholder="Enter your full name"
                  value={responderName}
                  onChange={(e) => setResponderName(e.target.value)}
                  disabled={respondMutation.isPending}
                />
              </label>

              {dialogAction === 'decline' && (
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--bf-text)]">
                  Reason (optional)
                  <TextField.Root
                    name="reason"
                    maxLength={500}
                    placeholder="Optional note for the business"
                    value={declineReason}
                    onChange={(e) => setDeclineReason(e.target.value)}
                    disabled={respondMutation.isPending}
                  />
                </label>
              )}

              <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  color="gray"
                  disabled={respondMutation.isPending}
                  onClick={() => {
                    setDialogAction(null)
                    setFormError(null)
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  color={dialogAction === 'accept' ? 'green' : 'red'}
                  disabled={respondMutation.isPending}
                >
                  {respondMutation.isPending
                    ? 'Sending...'
                    : dialogAction === 'accept'
                      ? 'Confirm accept'
                      : 'Confirm decline'}
                </Button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </>,
  )
}
