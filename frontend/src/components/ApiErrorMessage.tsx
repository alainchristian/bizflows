import { Link } from 'react-router-dom'
import { ApiError, PLAN_LIMIT_REACHED_CODE } from '../lib/api.ts'

interface ApiErrorMessageProps {
  error: unknown
  fallback?: string
}

export function ApiErrorMessage({
  error,
  fallback = 'Something went wrong. Please try again.',
}: ApiErrorMessageProps) {
  if (!(error instanceof ApiError)) {
    return <>{fallback}</>
  }

  if (error.code === PLAN_LIMIT_REACHED_CODE) {
    return (
      <>
        {error.message}{' '}
        <Link to="/billing" className="font-medium underline">
          Plan &amp; billing
        </Link>
      </>
    )
  }

  return <>{error.message}</>
}
