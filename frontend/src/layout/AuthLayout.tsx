import { Link, Outlet } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'
import { IconMoon, IconSun } from '../components/Icons.tsx'
import { useThemeStore } from '../stores/theme-store.ts'

export function AuthLayout() {
  const mode = useThemeStore((s) => s.mode)
  const toggleMode = useThemeStore((s) => s.toggleMode)

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bf-bg)] text-[var(--bf-text)] lg:grid-cols-12">
      <aside className="hidden flex-col justify-between border-r border-slate-800 bg-[#0B0F17] p-10 text-slate-100 lg:col-span-5 lg:flex">
        <Link to="/" className="flex items-center gap-2.5 text-white no-underline">
          <BrandMark className="h-7 w-7" />
          <span className="text-[15px] font-bold tracking-tight">BizFlow</span>
        </Link>

        <div className="max-w-md space-y-4">
          <span className="inline-flex items-center rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-0.5 text-xs font-medium text-blue-400">
            Business Operating Platform
          </span>
          <h2 className="text-3xl font-semibold tracking-tight text-white">
            Run CRM, quotations, and invoicing from one disciplined workspace.
          </h2>
          <p className="text-sm leading-relaxed text-slate-400">
            Integer minor-unit accounting, snapshotted tax rules, sequential invoice numbering, and
            PostgreSQL row-level tenant isolation built in from day one.
          </p>
        </div>

        <p className="font-numeric text-xs text-slate-500">
          CRM · Quotations · Invoicing · Multi-Org RBAC
        </p>
      </aside>

      <main className="flex flex-col justify-between px-6 py-6 lg:col-span-7">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 text-[var(--bf-text)] lg:hidden">
            <BrandMark className="h-6 w-6" />
            <span className="text-sm font-bold">BizFlow</span>
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={toggleMode}
              aria-label="Toggle theme"
              className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] p-1.5 text-[var(--bf-text-secondary)] hover:text-[var(--bf-text)]"
            >
              {mode === 'light' ? <IconMoon className="h-4 w-4" /> : <IconSun className="h-4 w-4" />}
            </button>
            <Link
              to="/"
              className="text-xs font-medium text-[var(--bf-text-secondary)] hover:text-[var(--bf-text)]"
            >
              ← Back to home
            </Link>
          </div>
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-10">
          <div className="bf-card p-7 shadow-[var(--bf-shadow-sm)] sm:p-8">
            <Outlet />
          </div>
        </div>

        <div className="h-4" />
      </main>
    </div>
  )
}
