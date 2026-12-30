import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  useCanCreateOrganization,
  useOrganizationWriteAccess,
} from '../features/organizations/use-organization-write-access.ts'
import { useThemeStore } from '../stores/theme-store.ts'
import { IconSearch } from './Icons.tsx'

interface CommandItem {
  id: string
  label: string
  section: string
  hint?: string
  disabled?: boolean
  disabledReason?: string
  action: () => void
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  const toggleTheme = useThemeStore((s) => s.toggleMode)
  const themeMode = useThemeStore((s) => s.mode)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const { canCreate: canCreateOrg, disabledReason: createOrgDisabledReason } =
    useCanCreateOrganization()
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const go = (path: string) => {
    navigate(path)
    setQuery('')
    onClose()
  }

  const commands: CommandItem[] = [
    { id: 'overview', label: 'Dashboard Overview', section: 'Navigate', action: () => go('/overview') },
    { id: 'leads', label: 'CRM — Leads', section: 'Navigate', action: () => go('/crm/leads') },
    { id: 'customers', label: 'CRM — Customers', section: 'Navigate', action: () => go('/crm/customers') },
    { id: 'quotations', label: 'Sales — Quotations', section: 'Navigate', action: () => go('/quotations') },
    { id: 'invoices', label: 'Billing — Invoices', section: 'Navigate', action: () => go('/invoices') },
    { id: 'payments', label: 'Billing — Payments', section: 'Navigate', action: () => go('/payments') },
    { id: 'catalog', label: 'Products & Services Catalog', section: 'Navigate', action: () => go('/catalog') },
    { id: 'tax', label: 'Tax Rules & Settings', section: 'Workspace', action: () => go('/tax-rules') },
    { id: 'team', label: 'Team & Permissions', section: 'Workspace', action: () => go('/team') },
    { id: 'account', label: 'Account Settings', section: 'Workspace', action: () => go('/account') },
    {
      id: 'new-quote',
      label: 'Create new quotation',
      section: 'Quick Actions',
      hint: canWrite ? 'Action' : 'Suspended',
      disabled: !canWrite,
      disabledReason: writeDisabledReason,
      action: () => go('/quotations/new'),
    },
    {
      id: 'new-invoice',
      label: 'Create new invoice',
      section: 'Quick Actions',
      hint: canWrite ? 'Action' : 'Suspended',
      disabled: !canWrite,
      disabledReason: writeDisabledReason,
      action: () => go('/invoices/new'),
    },
    {
      id: 'new-org',
      label: 'Create new organization',
      section: 'Quick Actions',
      hint: canCreateOrg ? 'Action' : 'Suspended',
      disabled: !canCreateOrg,
      disabledReason: createOrgDisabledReason,
      action: () => go('/organizations/new'),
    },
    {
      id: 'theme',
      label: `Switch to ${themeMode === 'light' ? 'dark' : 'light'} theme`,
      section: 'Preferences',
      hint: 'Theme',
      action: () => {
        toggleTheme()
        onClose()
      },
    },
    {
      id: 'guidelines',
      label: 'Open BizFlow Design Guidelines',
      section: 'Reference',
      hint: '8 screens',
      action: () => go('/design-guidelines'),
    },
  ]

  const filtered = commands.filter((c) =>
    `${c.label} ${c.section}`.toLowerCase().includes(query.trim().toLowerCase()),
  )

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-24"
      role="dialog"
      aria-modal="true"
      aria-label="Global command search"
    >
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-[var(--bf-border)] bg-[var(--bf-surface)] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--bf-border)] px-4 py-3">
          <IconSearch className="h-4 w-4 text-[var(--bf-text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a page, action, or setting..."
            className="w-full bg-transparent text-sm text-[var(--bf-text)] outline-none placeholder:text-[var(--bf-text-muted)]"
          />
          <kbd className="font-numeric rounded border border-[var(--bf-border)] px-1.5 py-0.5 text-[10px] text-[var(--bf-text-muted)]">
            ESC
          </kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--bf-text-muted)]">
              No matching commands.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={item.disabled}
                title={item.disabledReason}
                onClick={item.action}
                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm text-[var(--bf-text)] transition-colors hover:bg-[var(--bf-bg-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <div>
                  <span className="font-medium">{item.label}</span>
                  <span className="ml-2 text-xs text-[var(--bf-text-muted)]">{item.section}</span>
                </div>
                {item.hint && (
                  <span className="font-numeric text-[11px] text-[var(--bf-text-muted)]">
                    {item.hint}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
