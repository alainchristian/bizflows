import { useState } from 'react'
import { PageHeader } from '../../components/PageHeader.tsx'
import { StatusBadge } from '../../components/StatusBadge.tsx'

type Viewport = 'desktop' | 'tablet' | 'mobile'

const SPECS: Record<Viewport, { width: string; label: string; cols: string; nav: string }> = {
  desktop: {
    width: '100%',
    label: 'Desktop (≥1280px)',
    cols: 'grid-cols-4',
    nav: 'Expanded 240px sidebar + persistent top command bar',
  },
  tablet: {
    width: '768px',
    label: 'Tablet (768px–1024px)',
    cols: 'grid-cols-2',
    nav: 'Collapsible icon rail or top navigation bar + 2-column KPI grid',
  },
  mobile: {
    width: '375px',
    label: 'Mobile (375px)',
    cols: 'grid-cols-1',
    nav: 'Compact header + horizontal module strip + stacked cards/lists',
  },
}

export function ResponsiveDesignScreen() {
  const [viewport, setViewport] = useState<Viewport>('desktop')
  const spec = SPECS[viewport]

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Screen 07 · Adaptability"
        title="Responsive Design Standards"
        description="Layouts adapt structure across breakpoints rather than shrinking desktop UI. Switch viewports below to inspect layout behavior."
        actions={
          <div className="inline-flex rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] p-0.5 text-xs">
            {(['desktop', 'tablet', 'mobile'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setViewport(v)}
                className={`rounded px-3 py-1 font-medium capitalize ${
                  viewport === v
                    ? 'bg-[var(--bf-brand)] text-white'
                    : 'text-[var(--bf-text-secondary)]'
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        }
      />

      <p className="text-xs text-[var(--bf-text-secondary)]">
        <strong>{spec.label}:</strong> {spec.nav}
      </p>

      <div className="overflow-x-auto rounded-xl border border-dashed border-[var(--bf-border-strong)] bg-[var(--bf-bg-subtle)] p-4">
        <div
          style={{ maxWidth: spec.width }}
          className="mx-auto overflow-hidden rounded-lg border border-[var(--bf-border)] bg-[var(--bf-bg)] shadow-md transition-all"
        >
          <div className="flex items-center justify-between border-b border-[var(--bf-border)] bg-[var(--bf-surface)] px-4 py-2.5 text-xs">
            <span className="font-semibold">BizFlow · Invoices</span>
            <StatusBadge tone="brand">{viewport}</StatusBadge>
          </div>
          <div className="space-y-4 p-4">
            <div className={`grid gap-3 ${spec.cols}`}>
              {[
                { k: 'Billed', v: '$34,500' },
                { k: 'Outstanding', v: '$5,600' },
                { k: 'Overdue', v: '1' },
                { k: 'Drafts', v: '3' },
              ].map((m) => (
                <div key={m.k} className="bf-card p-3">
                  <p className="text-[11px] text-[var(--bf-text-muted)]">{m.k}</p>
                  <p className="font-numeric mt-1 text-base font-semibold">{m.v}</p>
                </div>
              ))}
            </div>
            <div className="bf-card divide-y divide-[var(--bf-border)] text-xs">
              {['INV-0042 · Northwind · $4,800', 'INV-0041 · Acme · $7,200'].map((line) => (
                <div key={line} className="flex items-center justify-between px-3.5 py-2.5">
                  <span className="font-numeric">{line}</span>
                  <StatusBadge tone="success">Paid</StatusBadge>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
