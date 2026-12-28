import { Button, Callout, Checkbox } from '@radix-ui/themes'
import { useState } from 'react'
import { PageHeader } from '../../components/PageHeader.tsx'
import { StatusBadge, type StatusTone } from '../../components/StatusBadge.tsx'

interface SampleRow {
  id: string
  client: string
  category: string
  date: string
  amount: string
  status: 'Paid' | 'Pending' | 'Overdue'
}

const ROWS: SampleRow[] = [
  { id: 'INV-0042', client: 'Northwind Studio', category: 'Design Retainer', date: '2026-12-18', amount: '$4,800.00', status: 'Paid' },
  { id: 'INV-0041', client: 'Acme Advisory', category: 'Architecture Audit', date: '2026-12-14', amount: '$7,200.00', status: 'Pending' },
  { id: 'INV-0040', client: 'Helios Labs', category: 'Quarterly Support', date: '2026-12-02', amount: '$1,950.00', status: 'Overdue' },
  { id: 'INV-0039', client: 'Vanguard Legal', category: 'System Migration', date: '2026-11-28', amount: '$12,400.00', status: 'Paid' },
]

const TONE: Record<SampleRow['status'], StatusTone> = {
  Paid: 'success',
  Pending: 'warning',
  Overdue: 'danger',
}

export function DataManagementScreen() {
  const [viewState, setViewState] = useState<'default' | 'loading' | 'empty' | 'error'>('default')
  const [statusFilter, setStatusFilter] = useState<'All' | SampleRow['status']>('All')
  const [selected, setSelected] = useState<string[]>([])

  const visibleRows = ROWS.filter((r) => statusFilter === 'All' || r.status === statusFilter)
  const toggleRow = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Screen 04 · Tables"
        title="Data Management Guidelines"
        description="First-class enterprise tables with status filters, tabular numeric alignment, bulk selection, and explicit loading/empty/error states."
        actions={
          <div className="inline-flex rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] p-0.5 text-xs">
            {(['default', 'loading', 'empty', 'error'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setViewState(st)}
                className={`rounded px-2.5 py-1 font-medium capitalize ${
                  viewState === st
                    ? 'bg-[var(--bf-brand)] text-white'
                    : 'text-[var(--bf-text-secondary)]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        }
      />

      {viewState === 'error' ? (
        <Callout.Root color="red">
          <Callout.Text>
            Could not load invoices from the server. Check your connection and try again.
          </Callout.Text>
        </Callout.Root>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)]">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--bf-border)] px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', 'Paid', 'Pending', 'Overdue'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilter(f)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    statusFilter === f
                      ? 'bg-[var(--bf-brand-soft)] text-[var(--bf-brand)]'
                      : 'text-[var(--bf-text-secondary)] hover:bg-[var(--bf-bg-subtle)]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            {selected.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-medium text-[var(--bf-brand)]">
                  {selected.length} selected
                </span>
                <Button size="1" variant="soft" onClick={() => setSelected([])}>
                  Clear
                </Button>
              </div>
            )}
          </div>

          {viewState === 'loading' ? (
            <div className="space-y-3 p-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-9 animate-pulse rounded bg-[var(--bf-bg-subtle)]" />
              ))}
            </div>
          ) : viewState === 'empty' ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-[var(--bf-text)]">No matching invoices</p>
              <p className="mt-1 text-xs text-[var(--bf-text-muted)]">
                Adjust your status filters or create a new invoice to get started.
              </p>
              <Button size="2" className="mt-4" onClick={() => setViewState('default')}>
                Reset view
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--bf-border)] bg-[var(--bf-bg)] text-[11px] font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
                    <th className="w-10 px-4 py-3" />
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--bf-border)]">
                  {visibleRows.map((row) => (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-[var(--bf-surface-hover)]"
                    >
                      <td className="px-4 py-3">
                        <Checkbox
                          checked={selected.includes(row.id)}
                          onCheckedChange={() => toggleRow(row.id)}
                        />
                      </td>
                      <td className="font-numeric px-4 py-3 font-medium">{row.id}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{row.client}</p>
                        <p className="text-xs text-[var(--bf-text-muted)]">{row.category}</p>
                      </td>
                      <td className="font-numeric px-4 py-3 text-xs text-[var(--bf-text-secondary)]">
                        {row.date}
                      </td>
                      <td className="font-numeric px-4 py-3 text-right font-medium">{row.amount}</td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={TONE[row.status]}>{row.status}</StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button size="1" variant="outline" color="gray">
                          Details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
