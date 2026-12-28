import { Link } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--color-paper)] px-6 text-center">
      <BrandMark className="h-9 w-9" />
      <p className="font-numeric mt-6 text-xs uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
        404 · Not found
      </p>
      <h1 className="font-editorial mt-2 text-4xl text-[var(--color-ink)]">
        This page isn't in the ledger.
      </h1>
      <p className="mt-2 max-w-sm text-sm text-[var(--color-ink-secondary)]">
        The link may be outdated or you may have mistyped the address.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center bg-[var(--color-vermilion)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--color-vermilion-hover)]"
      >
        Return home
      </Link>
    </div>
  )
}
