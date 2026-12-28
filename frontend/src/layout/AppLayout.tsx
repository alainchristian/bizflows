import type { ComponentType, SVGProps } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'
import {
  IconAccount,
  IconCatalog,
  IconCustomers,
  IconInvoices,
  IconLeads,
  IconOverview,
  IconQuotations,
  IconTax,
  IconTeam,
} from '../components/Icons.tsx'
import { OrgSwitcher } from '../components/OrgSwitcher.tsx'
import { useAuthStore } from '../stores/auth-store.ts'

interface NavItem {
  to: string
  label: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
}

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Ledger',
    items: [{ to: '/overview', label: 'Overview', icon: IconOverview }],
  },
  {
    title: 'CRM',
    items: [
      { to: '/crm/leads', label: 'Leads', icon: IconLeads },
      { to: '/crm/customers', label: 'Customers', icon: IconCustomers },
    ],
  },
  {
    title: 'Sales & Billing',
    items: [
      { to: '/quotations', label: 'Quotations', icon: IconQuotations },
      { to: '/invoices', label: 'Invoices', icon: IconInvoices },
      { to: '/catalog', label: 'Catalog', icon: IconCatalog },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { to: '/tax-rules', label: 'Tax rules', icon: IconTax },
      { to: '/team', label: 'Team', icon: IconTeam },
      { to: '/account', label: 'Account', icon: IconAccount },
    ],
  },
]

export function AppLayout() {
  const user = useAuthStore((state) => state.user)

  return (
    <div className="flex min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)]">
      {/* Desktop Swiss ruled sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--color-ink)] bg-[var(--color-surface)] md:flex">
        <div className="flex h-16 items-center justify-between border-b border-[var(--color-ink)] px-5">
          <Link to="/" className="flex items-center gap-2.5 text-[var(--color-ink)] no-underline">
            <BrandMark className="h-7 w-7" />
            <span className="text-[15px] font-bold tracking-tight">BizFlow</span>
          </Link>
          <span className="font-numeric text-[10px] uppercase tracking-widest text-[var(--color-ink-muted)]">
            LEDGER
          </span>
        </div>

        <div className="border-b border-[var(--color-hairline)] bg-[var(--color-paper)]/60 px-4 py-3.5">
          <p className="font-numeric mb-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
            Entity
          </p>
          <OrgSwitcher />
        </div>

        <nav className="flex-1 overflow-y-auto py-4">
          <div className="flex flex-col gap-5">
            {NAV_GROUPS.map((group) => (
              <div key={group.title}>
                <p className="font-numeric px-5 pb-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-[var(--color-ink-muted)]">
                  {group.title}
                </p>
                <div className="flex flex-col">
                  {group.items.map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 border-l-2 px-5 py-2 text-sm font-medium transition-colors ${
                          isActive
                            ? 'border-[var(--color-vermilion)] bg-[var(--color-paper)] text-[var(--color-ink)]'
                            : 'border-transparent text-[var(--color-ink-secondary)] hover:bg-[var(--color-paper)]/60 hover:text-[var(--color-ink)]'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>

        {user && (
          <div className="border-t border-[var(--color-ink)] bg-[var(--color-paper)]/60 px-4 py-3.5">
            <Link
              to="/account"
              className="flex items-center gap-2.5 px-1 py-0.5 transition-colors hover:text-[var(--color-vermilion)]"
            >
              <span className="font-numeric flex h-8 w-8 shrink-0 items-center justify-center border border-[var(--color-ink)] bg-[var(--color-surface)] text-xs font-semibold text-[var(--color-ink)]">
                {user.fullName
                  .split(' ')
                  .map((part) => part[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                  {user.fullName}
                </p>
                <p className="truncate text-[11px] text-[var(--color-ink-muted)]">{user.email}</p>
              </div>
            </Link>
          </div>
        )}
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-ink)] bg-[var(--color-surface)] px-4 py-3 md:hidden">
          <Link to="/" className="flex items-center gap-2 text-[var(--color-ink)]">
            <BrandMark className="h-6 w-6" />
            <span className="text-sm font-bold">BizFlow</span>
          </Link>
          <OrgSwitcher />
          <nav className="flex w-full items-center gap-1 overflow-x-auto pt-1 text-xs">
            {NAV_GROUPS.flatMap((g) => g.items).map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `shrink-0 border-b-2 px-2.5 py-1.5 font-medium ${
                    isActive
                      ? 'border-[var(--color-vermilion)] text-[var(--color-ink)]'
                      : 'border-transparent text-[var(--color-ink-secondary)]'
                  }`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-7 sm:px-9 sm:py-9">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
