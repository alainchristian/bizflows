import { DropdownMenu } from '@radix-ui/themes'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState, type ComponentType, type SVGProps } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'
import { CommandPalette } from '../components/CommandPalette.tsx'
import {
  IconAccount,
  IconCatalog,
  IconCustomers,
  IconInvoices,
  IconLeads,
  IconMoon,
  IconOverview,
  IconPayments,
  IconPlus,
  IconQuotations,
  IconReports,
  IconSearch,
  IconSidebar,
  IconSun,
  IconTax,
  IconTeam,
} from '../components/Icons.tsx'
import { OrgSwitcher } from '../components/OrgSwitcher.tsx'
import { meRequest, resendVerificationRequest } from '../features/auth/api.ts'
import { getCurrentOrganization } from '../features/organizations/api.ts'
import { useCurrentOrganizationRole } from '../features/organizations/use-current-org-role.ts'
import {
  useCanCreateOrganization,
  useOrganizationWriteAccess,
} from '../features/organizations/use-organization-write-access.ts'
import { ORGANIZATION_SUSPENDED_MESSAGE } from '../lib/api.ts'
import { useAuthStore } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'
import { useThemeStore } from '../stores/theme-store.ts'

interface NavItem {
  to: string
  label: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
  requiresReportsAccess?: boolean
}

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'General',
    items: [
      { to: '/overview', label: 'Dashboard', icon: IconOverview },
      { to: '/reports', label: 'Reports', icon: IconReports, requiresReportsAccess: true },
    ],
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
      { to: '/payments', label: 'Payments', icon: IconPayments },
      { to: '/expenses', label: 'Expenses', icon: IconPayments },
      { to: '/catalog', label: 'Catalog', icon: IconCatalog },
    ],
  },
  {
    title: 'Settings',
    items: [
      { to: '/tax-rules', label: 'Tax rules', icon: IconTax },
      { to: '/team', label: 'Team', icon: IconTeam },
      { to: '/billing', label: 'Plan & billing', icon: IconPayments },
      { to: '/account', label: 'Account', icon: IconAccount },
    ],
  },
]

function buildBreadcrumb(pathname: string): { section: string; page: string } {
  if (pathname.startsWith('/overview')) return { section: 'General', page: 'Dashboard' }
  if (pathname.startsWith('/reports')) return { section: 'General', page: 'Reports' }
  if (pathname.startsWith('/crm/leads')) return { section: 'CRM', page: 'Leads' }
  if (pathname.startsWith('/crm/customers')) return { section: 'CRM', page: 'Customers' }
  if (pathname.startsWith('/quotations/new')) return { section: 'Sales', page: 'New Quotation' }
  if (pathname.startsWith('/quotations')) return { section: 'Sales', page: 'Quotations' }
  if (pathname.startsWith('/invoices/new')) return { section: 'Billing', page: 'New Invoice' }
  if (pathname.startsWith('/invoices')) return { section: 'Billing', page: 'Invoices' }
  if (pathname.startsWith('/payments')) return { section: 'Billing', page: 'Payments' }
  if (pathname.startsWith('/expenses')) return { section: 'Finance', page: 'Expenses' }
  if (pathname.startsWith('/catalog')) return { section: 'Sales', page: 'Catalog' }
  if (pathname.startsWith('/tax-rules')) return { section: 'Settings', page: 'Tax Rules' }
  if (pathname.startsWith('/team')) return { section: 'Settings', page: 'Team' }
  if (pathname.startsWith('/billing')) return { section: 'Settings', page: 'Plan & billing' }
  if (pathname.startsWith('/organizations/new')) return { section: 'Workspace', page: 'New Organization' }
  if (pathname.startsWith('/account')) return { section: 'Settings', page: 'Account' }
  return { section: 'Workspace', page: 'BizFlow' }
}

export function AppLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const themeMode = useThemeStore((state) => state.mode)
  const toggleTheme = useThemeStore((state) => state.toggleMode)
  const [collapsed, setCollapsed] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const { canViewReports } = useCurrentOrganizationRole()

  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.requiresReportsAccess || canViewReports),
  })).filter((group) => group.items.length > 0)

  const currentOrgQuery = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: Boolean(currentOrganizationId),
    retry: false,
  })
  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: meRequest,
    enabled: Boolean(user),
    retry: false,
  })
  const resendVerificationMutation = useMutation({
    mutationFn: resendVerificationRequest,
  })
  const isEmailUnverified = meQuery.data?.emailVerified === false
  const { isSuspended, writeDisabledReason } = useOrganizationWriteAccess()
  const {
    canCreate: canCreateOrganization,
    disabledReason: createOrgDisabledReason,
  } = useCanCreateOrganization()
  const subscription = currentOrgQuery.data?.subscription
  const isExpired = !isSuspended && subscription?.state === 'expired'
  const hasPrepaidTrial =
    subscription?.state === 'trialing' && Boolean(subscription.paidUntil)
  const isExpiringSoon =
    !isSuspended &&
    !isExpired &&
    !hasPrepaidTrial &&
    subscription !== undefined &&
    (subscription.inGracePeriod ||
      ((subscription.state === 'trialing' || subscription.state === 'active') &&
        subscription.daysLeft !== null &&
        subscription.daysLeft <= 7))

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const crumb = buildBreadcrumb(location.pathname)
  const initials = user
    ? user.fullName
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'BF'

  return (
    <div className="flex min-h-screen bg-[var(--bf-bg)] text-[var(--bf-text)]">
      {/* Compact & Expandable Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-[var(--bf-border)] bg-[var(--bf-surface)] transition-[width] duration-150 md:flex ${
          collapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[var(--bf-border)] px-4">
          <Link to="/" className="flex items-center gap-2.5 overflow-hidden text-[var(--bf-text)]">
            <BrandMark className="h-7 w-7 shrink-0" />
            {!collapsed && <span className="text-[15px] font-bold tracking-tight">BizFlow</span>}
          </Link>
        </div>

        {!collapsed && (
          <div className="border-b border-[var(--bf-border)] px-3.5 py-3">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
              Workspace
            </p>
            <OrgSwitcher />
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          <div className="flex flex-col gap-4">
            {visibleNavGroups.map((group) => (
              <div key={group.title}>
                {!collapsed && (
                  <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
                    {group.title}
                  </p>
                )}
                <div className="flex flex-col gap-0.5">
                  {group.items.map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      title={collapsed ? label : undefined}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors ${
                          collapsed ? 'justify-center' : ''
                        } ${
                          isActive
                            ? 'bg-[var(--bf-brand-soft)] text-[var(--bf-brand)]'
                            : 'text-[var(--bf-text-secondary)] hover:bg-[var(--bf-bg-subtle)] hover:text-[var(--bf-text)]'
                        }`
                      }
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" />
                      {!collapsed && <span>{label}</span>}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>

        {user && (
          <div className="border-t border-[var(--bf-border)] p-3">
            <Link
              to="/account"
              className={`flex items-center gap-2.5 rounded-md p-1.5 transition-colors hover:bg-[var(--bf-bg-subtle)] ${
                collapsed ? 'justify-center' : ''
              }`}
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--bf-brand-soft)] text-xs font-semibold text-[var(--bf-brand)]">
                {initials}
              </span>
              {!collapsed && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[var(--bf-text)]">
                    {user.fullName}
                  </p>
                  <p className="truncate text-[11px] text-[var(--bf-text-muted)]">{user.email}</p>
                </div>
              )}
            </Link>
          </div>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Navigation */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-[var(--bf-border)] bg-[var(--bf-surface)]/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label="Toggle sidebar"
              className="hidden rounded-md p-1.5 text-[var(--bf-text-muted)] transition-colors hover:bg-[var(--bf-bg-subtle)] hover:text-[var(--bf-text)] md:inline-flex"
            >
              <IconSidebar className="h-4 w-4" />
            </button>
            <Link to="/" className="flex items-center gap-2 md:hidden">
              <BrandMark className="h-6 w-6" />
            </Link>
            <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-xs sm:flex">
              <span className="text-[var(--bf-text-muted)]">{crumb.section}</span>
              <span className="text-[var(--bf-text-muted)]">/</span>
              <span className="font-medium text-[var(--bf-text)]">{crumb.page}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Global Command-K Search */}
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="flex items-center gap-2 rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-xs text-[var(--bf-text-muted)] transition-colors hover:border-[var(--bf-border-strong)] hover:text-[var(--bf-text)]"
            >
              <IconSearch className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search or jump to...</span>
              <kbd className="font-numeric hidden rounded border border-[var(--bf-border)] bg-[var(--bf-surface)] px-1 py-0.2 text-[10px] md:inline">
                ⌘K
              </kbd>
            </button>

            {/* Quick Create Menu */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bf-brand)] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bf-brand-hover)]"
                >
                  <IconPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">New</span>
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content align="end">
                <DropdownMenu.Item
                  disabled={isSuspended}
                  title={writeDisabledReason}
                  onClick={() => navigate('/invoices/new')}
                >
                  New Invoice
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  disabled={isSuspended}
                  title={writeDisabledReason}
                  onClick={() => navigate('/quotations/new')}
                >
                  New Quotation
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  disabled={isSuspended}
                  title={writeDisabledReason}
                  onClick={() => navigate('/crm/leads')}
                >
                  New Lead
                </DropdownMenu.Item>
                <DropdownMenu.Separator />
                <DropdownMenu.Item
                  disabled={!canCreateOrganization}
                  title={createOrgDisabledReason}
                  onClick={() => navigate('/organizations/new')}
                >
                  New Organization
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>

            {/* Theme Switcher */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${themeMode === 'light' ? 'dark' : 'light'} theme`}
              className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-1.5 text-[var(--bf-text-secondary)] transition-colors hover:bg-[var(--bf-bg-subtle)] hover:text-[var(--bf-text)]"
            >
              {themeMode === 'light' ? (
                <IconMoon className="h-4 w-4" />
              ) : (
                <IconSun className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Mobile navigation strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--bf-border)] bg-[var(--bf-surface)] px-4 py-2 md:hidden">
          <div className="w-40">
            <OrgSwitcher />
          </div>
          <nav className="flex w-full items-center gap-1 overflow-x-auto text-xs">
            {visibleNavGroups.flatMap((g) => g.items).map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  `shrink-0 rounded-md px-2.5 py-1.5 font-medium ${
                    isActive
                      ? 'bg-[var(--bf-brand-soft)] text-[var(--bf-brand)]'
                      : 'text-[var(--bf-text-secondary)]'
                  }`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>

        {isEmailUnverified ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 sm:px-6"
          >
            <span>
              Please verify your email address to send invoices or quotations and accept
              invitations.
              {resendVerificationMutation.isSuccess
                ? ' Verification email sent.'
                : resendVerificationMutation.isError
                  ? ' Could not resend verification email. Please try again.'
                  : ''}
            </span>
            <button
              type="button"
              disabled={resendVerificationMutation.isPending}
              onClick={() => resendVerificationMutation.mutate()}
              className="rounded border border-amber-400 bg-white px-2.5 py-1 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-60"
            >
              {resendVerificationMutation.isPending ? 'Sending...' : 'Resend'}
            </button>
          </div>
        ) : null}

        {isSuspended ? (
          <div
            role="alert"
            className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 sm:px-6"
          >
            {ORGANIZATION_SUSPENDED_MESSAGE}
          </div>
        ) : isExpired ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 sm:px-6"
          >
            <span>
              Your trial or subscription has expired. You can view and download records, or switch
              to the Free plan.
            </span>
            <Link to="/billing" className="underline">
              Plan &amp; billing
            </Link>
          </div>
        ) : isExpiringSoon && subscription ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-950 sm:px-6"
          >
            <span>
              {subscription.inGracePeriod
                ? `Your paid period has ended. You are in the grace period (${subscription.daysLeft ?? 0} day(s) left).`
                : subscription.state === 'trialing'
                  ? `Your trial ends in ${subscription.daysLeft ?? 0} day(s).`
                  : `Your subscription ends in ${subscription.daysLeft ?? 0} day(s).`}
            </span>
            <Link to="/billing" className="font-medium underline">
              Plan &amp; billing
            </Link>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-7 sm:py-8">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  )
}
