import { useState } from 'react'
import { MetricStrip } from '../../components/MetricStrip.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { StatusBadge } from '../../components/StatusBadge.tsx'

const SERIES: Record<'6m' | '12m', { month: string; billed: number; collected: number }[]> = {
  '6m': [
    { month: 'Jul', billed: 18400, collected: 17200 },
    { month: 'Aug', billed: 22100, collected: 21500 },
    { month: 'Sep', billed: 19800, collected: 18900 },
    { month: 'Oct', billed: 26400, collected: 24100 },
    { month: 'Nov', billed: 29200, collected: 26800 },
    { month: 'Dec', billed: 34500, collected: 28900 },
  ],
  '12m': [
    { month: 'Jan', billed: 12000, collected: 12000 },
    { month: 'Mar', billed: 15800, collected: 15200 },
    { month: 'May', billed: 17900, collected: 17100 },
    { month: 'Jul', billed: 18400, collected: 17200 },
    { month: 'Sep', billed: 19800, collected: 18900 },
    { month: 'Dec', billed: 34500, collected: 28900 },
  ],
}

export function DashboardGuidelinesScreen() {
  const [range, setRange] = useState<'6m' | '12m'>('6m')
  const [hovered, setHovered] = useState<string | null>(null)
  const data = SERIES[range]
  const maxVal = Math.max(...data.map((d) => d.billed))

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Screen 03 · Executive View"
        title="Dashboard Design Guidelines"
        description="KPIs always pair totals with real underlying counts; charts communicate concrete financial trends without decorative noise."
      />

      <MetricStrip
        items={[
          { label: 'Billed Revenue (MTD)', value: '34,500.00', unit: 'USD', detail: '14 invoices issued' },
          { label: 'Collected', value: '28,900.00', unit: 'USD', detail: '83.8% of billed', accent: 'success' },
          { label: 'Outstanding', value: '5,600.00', unit: 'USD', detail: '3 invoices awaiting payment', accent: 'brand' },
          { label: 'Overdue', value: '1,450.00', unit: 'USD', detail: '1 invoice past due', accent: 'danger' },
        ]}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Meaningful financial chart */}
        <section className="bf-card p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--bf-text)]">
                Billed vs. Collected Revenue
              </h2>
              <p className="text-xs text-[var(--bf-text-muted)]">
                Hover any bar to inspect exact currency amounts
              </p>
            </div>
            <div className="inline-flex rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-0.5 text-xs">
              {(['6m', '12m'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`rounded px-2.5 py-1 font-medium uppercase ${
                    range === r
                      ? 'bg-[var(--bf-surface)] text-[var(--bf-text)] shadow-xs'
                      : 'text-[var(--bf-text-muted)]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 grid grid-cols-6 items-end gap-4 pt-6">
            {data.map((pt) => {
              const billedPct = Math.round((pt.billed / maxVal) * 100)
              const collectedPct = Math.round((pt.collected / maxVal) * 100)
              const active = hovered === pt.month
              return (
                <div
                  key={pt.month}
                  onMouseEnter={() => setHovered(pt.month)}
                  onMouseLeave={() => setHovered(null)}
                  className="relative flex flex-col items-center gap-2"
                >
                  {active && (
                    <div className="font-numeric absolute -top-11 z-10 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1 text-[11px] whitespace-nowrap shadow-md">
                      Billed ${pt.billed.toLocaleString()} · Paid ${pt.collected.toLocaleString()}
                    </div>
                  )}
                  <div className="flex h-44 w-full items-end justify-center gap-1.5">
                    <div
                      className="w-4 rounded-t bg-[var(--bf-brand)]/25 transition-all"
                      style={{ height: `${billedPct}%` }}
                    />
                    <div
                      className="w-4 rounded-t bg-[var(--bf-brand)] transition-all"
                      style={{ height: `${collectedPct}%` }}
                    />
                  </div>
                  <span className="font-numeric text-xs text-[var(--bf-text-muted)]">
                    {pt.month}
                  </span>
                </div>
              )
            })}
          </div>
          <div className="mt-4 flex items-center gap-5 border-t border-[var(--bf-border)] pt-3 text-xs text-[var(--bf-text-muted)]">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[var(--bf-brand)]/30" /> Billed
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[var(--bf-brand)]" /> Collected
            </span>
          </div>
        </section>

        {/* Actionable Alerts & Pending Tasks */}
        <section className="bf-card flex flex-col justify-between p-6 lg:col-span-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Pending Actions</h2>
            <ul className="mt-4 divide-y divide-[var(--bf-border)] text-sm">
              <li className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium">Follow up INV-0039</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">7 days past due · $1,450.00</p>
                </div>
                <StatusBadge tone="danger">Overdue</StatusBadge>
              </li>
              <li className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium">Convert Quote Q-0021</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Accepted by Northwind Studio</p>
                </div>
                <StatusBadge tone="success">Accepted</StatusBadge>
              </li>
              <li className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium">Send Draft INV-0043</p>
                  <p className="text-xs text-[var(--bf-text-muted)]">Ready for client delivery</p>
                </div>
                <StatusBadge tone="neutral">Draft</StatusBadge>
              </li>
            </ul>
          </div>
          <p className="mt-4 rounded-md bg-[var(--bf-bg)] p-3 text-xs text-[var(--bf-text-secondary)]">
            <strong>Rule:</strong> Never show decorative percentages without the underlying dollar or record count.
          </p>
        </section>
      </div>
    </div>
  )
}
