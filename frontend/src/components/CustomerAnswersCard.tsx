import { Button, Callout } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  listUnseenQuotationAnswers,
  markAllQuotationResponsesSeen,
  markQuotationResponseSeen,
} from '../features/quotations/api.ts'
import { ApiError } from '../lib/api.ts'
import { formatMoney } from '../lib/intl.ts'
import { formatUtcDateTime } from '../lib/report-money.ts'
import { StatusBadge } from './StatusBadge.tsx'

interface CustomerAnswersCardProps {
  organizationId: string
  timezone?: string | null
  canWrite: boolean
  writeDisabledReason?: string
}

export function CustomerAnswersCard({
  organizationId,
  timezone,
  canWrite,
  writeDisabledReason,
}: CustomerAnswersCardProps) {
  const queryClient = useQueryClient()
  const queryKey = ['quotations', 'unseen-answers', organizationId] as const

  const answersQuery = useQuery({
    queryKey,
    queryFn: listUnseenQuotationAnswers,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  })

  useEffect(() => {
    const onFocus = () => {
      void queryClient.invalidateQueries({ queryKey: ['quotations', 'unseen-answers', organizationId] })
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
    }
  }, [organizationId, queryClient])

  const markOneMutation = useMutation({
    mutationFn: (quotationId: string) => markQuotationResponseSeen(quotationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })

  const markAllMutation = useMutation({
    mutationFn: (upToQuotationId: string) => markAllQuotationResponsesSeen(upToQuotationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })

  if (answersQuery.isLoading) {
    return (
      <section className="bf-card p-5" aria-labelledby="customer-answers-heading">
        <h2
          id="customer-answers-heading"
          className="text-sm font-semibold text-[var(--bf-text)]"
        >
          Customer answers
        </h2>
        <p className="mt-2 text-sm text-[var(--bf-text-muted)]">Loading customer answers...</p>
      </section>
    )
  }

  if (answersQuery.isError) {
    return (
      <section className="bf-card p-5" aria-labelledby="customer-answers-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="customer-answers-heading"
            className="text-sm font-semibold text-[var(--bf-text)]"
          >
            Customer answers
          </h2>
          <Button
            size="1"
            variant="outline"
            color="gray"
            onClick={() => void answersQuery.refetch()}
          >
            Retry
          </Button>
        </div>
        <p className="mt-2 text-sm text-[var(--bf-danger)]">
          Could not load customer answers.
        </p>
      </section>
    )
  }

  const data = answersQuery.data
  if (!data || data.totalCount === 0 || data.items.length === 0) {
    return (
      <section className="bf-card p-5" aria-labelledby="customer-answers-heading">
        <h2
          id="customer-answers-heading"
          className="text-sm font-semibold text-[var(--bf-text)]"
        >
          Customer answers
        </h2>
        <p className="mt-1.5 text-sm text-[var(--bf-text-muted)]">No new customer answers.</p>
      </section>
    )
  }

  const newestQuotationId = data.items[0].quotationId
  const mutationError = markOneMutation.isError
    ? markOneMutation.error
    : markAllMutation.isError
      ? markAllMutation.error
      : null

  return (
    <section
      className="bf-card p-5"
      aria-labelledby="customer-answers-heading"
      data-testid="customer-answers-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="customer-answers-heading"
            className="text-sm font-semibold text-[var(--bf-text)]"
          >
            Customer answers
          </h2>
          <span
            className="font-numeric inline-flex items-center rounded-full border border-[var(--bf-brand-border)] bg-[var(--bf-brand-soft)] px-2 py-0.5 text-xs font-medium text-[var(--bf-brand)]"
            data-testid="customer-answers-count"
          >
            {data.totalCount}
          </span>
          {data.totalCount > data.items.length && (
            <span className="text-xs text-[var(--bf-text-muted)]">
              Showing newest {data.items.length} of {data.totalCount}
            </span>
          )}
        </div>

        {data.canMarkSeen && (
          <Button
            size="1"
            variant="outline"
            color="gray"
            onClick={() => markAllMutation.mutate(newestQuotationId)}
            disabled={markAllMutation.isPending || !canWrite}
            title={writeDisabledReason}
          >
            {markAllMutation.isPending ? 'Marking...' : 'Mark all as seen'}
          </Button>
        )}
      </div>

      {mutationError && (
        <div className="mt-3">
          <Callout.Root color="red" role="alert">
            <Callout.Text>
              {mutationError instanceof ApiError
                ? mutationError.message
                : 'Could not update seen state. Please try again.'}
            </Callout.Text>
          </Callout.Root>
        </div>
      )}

      <ul className="mt-3 divide-y divide-[var(--bf-border)]">
        {data.items.map((item) => {
          const isMarkingThis =
            markOneMutation.isPending && markOneMutation.variables === item.quotationId
          return (
            <li
              key={item.quotationId}
              className="flex flex-col gap-2 py-3 first:pt-1 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/quotations/${item.quotationId}`}
                    className="font-numeric text-sm font-semibold text-[var(--bf-brand)] hover:underline"
                  >
                    {item.quotationNumber}
                  </Link>
                  <StatusBadge tone={item.outcome === 'accepted' ? 'success' : 'danger'}>
                    {item.outcome === 'accepted' ? 'Accepted' : 'Declined'}
                  </StatusBadge>
                  <span className="font-numeric text-xs font-medium text-[var(--bf-text)]">
                    {formatMoney(item.totalAmount, item.currencyCode)}
                  </span>
                </div>
                <p className="break-words text-sm text-[var(--bf-text)]">
                  {item.customerName}
                  {item.responderName ? (
                    <span className="text-[var(--bf-text-secondary)]">
                      {' · '}Answered by {item.responderName}
                    </span>
                  ) : null}
                </p>
                <p className="font-numeric text-xs text-[var(--bf-text-muted)]">
                  {formatUtcDateTime(item.respondedAt, timezone)}
                </p>
                {item.reason && (
                  <p className="break-words whitespace-pre-wrap text-xs text-[var(--bf-text-secondary)]">
                    Reason: {item.reason}
                  </p>
                )}
              </div>

              {data.canMarkSeen && (
                <div className="shrink-0">
                  <Button
                    size="1"
                    variant="soft"
                    color="gray"
                    onClick={() => markOneMutation.mutate(item.quotationId)}
                    disabled={isMarkingThis || markAllMutation.isPending || !canWrite}
                    title={writeDisabledReason}
                  >
                    {isMarkingThis ? 'Marking...' : 'Mark as seen'}
                  </Button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
