import { Button, Callout } from '@radix-ui/themes'
import { ApiError } from '../lib/api.ts'

interface QueryErrorBannerProps {
  title: string
  error: unknown
  onRetry: () => void
}

export function QueryErrorBanner({ title, error, onRetry }: QueryErrorBannerProps) {
  const detail =
    error instanceof ApiError
      ? error.message
      : error instanceof Error && error.message
        ? error.message
        : 'Please try again.'

  return (
    <Callout.Root color="red" role="alert">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Callout.Text>
          <span className="font-medium">{title}</span> — {detail}
        </Callout.Text>
        <Button size="1" variant="soft" color="red" onClick={onRetry}>
          Retry
        </Button>
      </div>
    </Callout.Root>
  )
}
