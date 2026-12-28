import { Link, Outlet } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'

export function AuthLayout() {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-[var(--color-paper)] lg:grid-cols-12">
      <aside className="hidden flex-col justify-between border-r border-[var(--color-ink)] bg-[var(--color-ink)] p-10 text-[var(--color-paper)] lg:col-span-5 lg:flex">
        <Link to="/" className="flex items-center gap-2.5 text-[var(--color-paper)] no-underline">
          <BrandMark className="h-7 w-7" />
          <span className="text-[15px] font-bold tracking-tight">BizFlow</span>
        </Link>

        <div className="max-w-md border-t border-white/20 pt-8">
          <p className="font-numeric text-[10px] uppercase tracking-[0.2em] text-[#e87c67]">
            Swiss Press · Financial Operations
          </p>
          <h2 className="font-editorial mt-3 text-5xl leading-[0.98] text-white">
            Every lead, quote, and invoice reconciled in one ledger.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-[#b9b4aa]">
            Built for service studios and consultancies that care about accurate tax rules,
            snapshotted pricing, and auditable billing.
          </p>
        </div>

        <p className="font-numeric border-t border-white/15 pt-4 text-[10px] uppercase tracking-[0.16em] text-[#8e8a81]">
          Integer minor units · PostgreSQL RLS · Append-only audit
        </p>
      </aside>

      <main className="flex flex-col justify-between px-6 py-8 lg:col-span-7">
        <div className="flex items-center justify-between lg:justify-end">
          <Link to="/" className="flex items-center gap-2 text-[var(--color-ink)] lg:hidden">
            <BrandMark className="h-6 w-6" />
            <span className="text-sm font-bold">BizFlow</span>
          </Link>
          <Link
            to="/"
            className="font-numeric text-[11px] uppercase tracking-[0.14em] text-[var(--color-ink-secondary)] transition-colors hover:text-[var(--color-vermilion)]"
          >
            ← Front page
          </Link>
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-10">
          <div className="border-2 border-[var(--color-ink)] bg-[var(--color-surface)] p-7 sm:p-8">
            <Outlet />
          </div>
        </div>

        <div className="h-4" />
      </main>
    </div>
  )
}
