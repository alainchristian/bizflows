import { Button, Callout, Theme } from '@radix-ui/themes'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'
import {
  downloadPublicDocumentPdf,
  getPublicDocument,
  type PublicDocument,
} from '../../features/document-sharing/api.ts'
import { ApiError } from '../../lib/api.ts'
import { formatMoney } from '../../lib/intl.ts'
import { formatReportLabel } from '../../lib/report-money.ts'
import { useThemeStore, type ThemeMode } from '../../stores/theme-store.ts'

function readDeviceColorScheme(): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light'
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * Follows the visitor's device color scheme (`prefers-color-scheme`) on the
 * public `/d/:token` page without reading, changing, or saving the app's
 * persisted theme preference.
 */
function useDeviceThemeMode(): ThemeMode {
  const [mode, setMode] = useState<ThemeMode>(readDeviceColorScheme)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      setMode(event.matches ? 'dark' : 'light')
    }
    mql.addEventListener?.('change', onChange)
    return () => {
      mql.removeEventListener?.('change', onChange)
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', mode === 'dark')
    return () => {
      // Restore the app's own theme class if the user navigates back into the app.
      const appMode = useThemeStore.getState().mode
      root.classList.toggle('dark', appMode === 'dark')
    }
  }, [mode])

  return mode
}

function getStatusDisplay(doc: PublicDocument): { label: string; tone: StatusTone } {
  if (doc.status === 'void') {
    return { label: 'Cancelled', tone: 'neutral' }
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
    case 'rejected':
      return { label, tone: 'danger' }
    default:
      return { label, tone: 'neutral' }
  }
}

export function PublicDocumentPage() {
  const { token } = useParams<{ token: string }>()
  const deviceMode = useDeviceThemeMode()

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

  if (error || !doc) {
    const isRateLimited = error instanceof ApiError && error.status === 429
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
  const statusDisplay = getStatusDisplay(doc)
  const typeLabel = isInvoice ? 'Invoice' : 'Quotation'

  return renderShell(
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
              This invoice has been cancelled. No payment is due and the PDF is no longer available.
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
              {formatMoney(doc.totalAmount, doc.currency)}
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
          <div className="pt-2">
            <Button
              size="3"
              className="w-full sm:w-auto"
              onClick={() => downloadMutation.mutate()}
              disabled={downloadMutation.isPending}
            >
              {downloadMutation.isPending ? 'Downloading PDF...' : 'Download PDF'}
            </Button>
          </div>
        )}
      </div>
    </article>,
  )
}
