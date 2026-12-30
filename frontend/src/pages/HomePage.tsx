import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'
import { IconArrowRight, IconCheck, IconMoon, IconSun } from '../components/Icons.tsx'
import { StatusBadge } from '../components/StatusBadge.tsx'
import { useAuthStore } from '../stores/auth-store.ts'
import { useThemeStore } from '../stores/theme-store.ts'

interface SpecimenLine {
  id: string
  name: string
  unitCents: number
  qty: number
  taxable: boolean
}

const INITIAL_LINES: SpecimenLine[] = [
  { id: 'audit', name: 'Architecture & UX Audit', unitCents: 420000, qty: 1, taxable: true },
  { id: 'eng', name: 'Engineering Retainer (Hours)', unitCents: 18500, qty: 24, taxable: true },
  { id: 'advisory', name: 'Quarterly Advisory (Exempt)', unitCents: 120000, qty: 1, taxable: false },
]

const TAX_BPS = 825

function formatMoney(cents: number): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100)
}

const CAPABILITIES = [
  {
    tag: 'CRM & Pipeline',
    title: 'Lead qualification to customer profiles',
    description:
      'Capture inbound leads, track status transitions, and convert qualified prospects into customer records with contacts, notes, and linked billing history.',
    status: 'Available now',
  },
  {
    tag: 'Catalog & Tax Engine',
    title: 'Integer-cent pricing with basis-point tax',
    description:
      'Define services, products, and inclusive or exclusive tax rules once. Every quotation and invoice snapshots prices and rates at creation so past documents never drift.',
    status: 'Available now',
  },
  {
    tag: 'Quotations & Invoicing',
    title: 'One-click conversion, PDFs & credit notes',
    description:
      'Deliver PDF quotations by email, convert accepted quotes into sequentially numbered invoices, track overdue dates automatically, and issue linked credit notes.',
    status: 'Available now',
  },
  {
    tag: 'Multi-Org & Security',
    title: 'Role-based access & PostgreSQL RLS',
    description:
      'Manage multiple organizations from a single account with Owner, Admin, and Member roles enforced at both the API guard and database row-level security layers.',
    status: 'Available now',
  },
]

const PLANS = [
  {
    name: 'Solo',
    description: 'For independent consultants and solo operators.',
    monthly: 19,
    annual: 15,
    highlighted: false,
    features: [
      '1 organization, 1 seat',
      'Unlimited leads & customers',
      'Catalog & basis-point tax rules',
      'Quotations & invoices with PDF delivery',
    ],
  },
  {
    name: 'Studio',
    description: 'For growing service teams and agencies.',
    monthly: 49,
    annual: 39,
    highlighted: true,
    features: [
      'Up to 10 team members with RBAC',
      'One-click quotation-to-invoice conversion',
      'Credit notes & automated overdue tracking',
      'Append-only financial audit log',
    ],
  },
  {
    name: 'Business',
    description: 'For multi-entity consultancies and operations teams.',
    monthly: 119,
    annual: 95,
    highlighted: false,
    features: [
      'Unlimited seats across organizations',
      'PostgreSQL row-level tenant isolation',
      'Custom invoice numbering prefixes',
      'Priority onboarding & support',
    ],
  },
]

export function HomePage() {
  const isAuthenticated = useAuthStore((state) => state.accessToken !== null)
  const mode = useThemeStore((s) => s.mode)
  const toggleMode = useThemeStore((s) => s.toggleMode)
  const [lines, setLines] = useState<SpecimenLine[]>(INITIAL_LINES)
  const [taxInclusive, setTaxInclusive] = useState(false)
  const [issued, setIssued] = useState(false)
  const [billing, setBilling] = useState<'annual' | 'monthly'>('annual')

  const adjustQty = (id: string, delta: number) =>
    setLines((prev) =>
      prev.map((l) => (l.id === id ? { ...l, qty: Math.max(1, l.qty + delta) } : l)),
    )

  let subtotalCents = 0
  let taxCents = 0
  let totalCents = 0
  for (const line of lines) {
    const gross = line.unitCents * line.qty
    if (!line.taxable) {
      subtotalCents += gross
      totalCents += gross
    } else if (taxInclusive) {
      const tax = Math.round((gross * TAX_BPS) / (10000 + TAX_BPS))
      subtotalCents += gross - tax
      taxCents += tax
      totalCents += gross
    } else {
      const tax = Math.round((gross * TAX_BPS) / 10000)
      subtotalCents += gross
      taxCents += tax
      totalCents += gross + tax
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bf-bg)] text-[var(--bf-text)]">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--bf-border)] bg-[var(--bf-surface)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-15 max-w-6xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2.5 text-[var(--bf-text)] no-underline">
            <BrandMark className="h-7 w-7" />
            <span className="text-[15px] font-bold tracking-tight">BizFlow</span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-[var(--bf-text-secondary)] md:flex">
            <a href="#platform" className="transition-colors hover:text-[var(--bf-text)]">
              Platform
            </a>
            <a href="#workflow" className="transition-colors hover:text-[var(--bf-text)]">
              Workflow
            </a>
            <a href="#pricing" className="transition-colors hover:text-[var(--bf-text)]">
              Pricing
            </a>
            <Link
              to="/design-guidelines"
              className="transition-colors hover:text-[var(--bf-brand)]"
            >
              Design System
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleMode}
              aria-label="Toggle theme"
              className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-2 text-[var(--bf-text-secondary)] transition-colors hover:text-[var(--bf-text)]"
            >
              {mode === 'light' ? <IconMoon className="h-4 w-4" /> : <IconSun className="h-4 w-4" />}
            </button>
            {isAuthenticated ? (
              <Link
                to="/overview"
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bf-brand)] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--bf-brand-hover)]"
              >
                Open workspace
                <IconArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-md px-3 py-2 text-sm font-medium text-[var(--bf-text-secondary)] hover:text-[var(--bf-text)]"
                >
                  Log in
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bf-brand)] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--bf-brand-hover)]"
                >
                  Start free
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="border-b border-[var(--bf-border)] bg-[var(--bf-surface)]">
        <div className="mx-auto max-w-6xl px-6 py-16 lg:py-22">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--bf-brand-border)] bg-[var(--bf-brand-soft)] px-3 py-1 text-xs font-medium text-[var(--bf-brand)]">
              Business Operating Platform · CRM, Quotations & Invoicing
            </div>
            <h1 className="mt-5 text-4xl font-bold tracking-tight text-[var(--bf-text)] sm:text-5xl lg:text-[56px] lg:leading-[1.06]">
              Financial precision for every client engagement.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[var(--bf-text-secondary)] sm:text-lg">
              Manage leads, standardize service catalogs, calculate exact inclusive or exclusive
              taxes, and convert accepted quotations into auditable invoices—all in one unified
              workspace.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to={isAuthenticated ? '/overview' : '/register'}
                className="inline-flex items-center gap-2 rounded-md bg-[var(--bf-brand)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--bf-brand-hover)]"
              >
                {isAuthenticated ? 'Go to dashboard' : 'Create your workspace'}
                <IconArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/design-guidelines"
                className="inline-flex items-center gap-2 rounded-md border border-[var(--bf-border-strong)] bg-[var(--bf-surface)] px-5 py-2.5 text-sm font-medium text-[var(--bf-text)] transition-colors hover:bg-[var(--bf-bg-subtle)]"
              >
                Inspect design system
              </Link>
            </div>
          </div>

          {/* Interactive Product Specimen */}
          <div className="mt-12 overflow-hidden rounded-xl border border-[var(--bf-border)] bg-[var(--bf-surface)] shadow-[var(--bf-shadow-md)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--bf-border)] bg-[var(--bf-bg)] px-5 py-3">
              <div className="flex items-center gap-3">
                <span className="font-numeric text-xs font-semibold text-[var(--bf-text)]">
                  {issued ? 'INV-0042' : 'Q-0018'}
                </span>
                <StatusBadge tone={issued ? 'brand' : 'success'}>
                  {issued ? 'Sent · Due in 14d' : 'Accepted'}
                </StatusBadge>
                <span className="hidden text-xs text-[var(--bf-text-muted)] sm:inline">
                  Northwind Architecture Studio
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTaxInclusive((v) => !v)}
                  className="font-numeric rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1 text-xs font-medium text-[var(--bf-text-secondary)] hover:text-[var(--bf-text)]"
                >
                  Tax: {taxInclusive ? 'Inclusive' : 'Exclusive'} (8.25%)
                </button>
                <button
                  type="button"
                  onClick={() => setIssued((v) => !v)}
                  className="rounded-md bg-[var(--bf-brand)] px-3 py-1 text-xs font-medium text-white hover:bg-[var(--bf-brand-hover)]"
                >
                  {issued ? '← View Quotation' : 'Convert to Invoice →'}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--bf-border)] bg-[var(--bf-bg)]/50 text-[11px] font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
                    <th className="px-5 py-2.5">Line Item</th>
                    <th className="px-4 py-2.5 text-right">Unit Price</th>
                    <th className="px-4 py-2.5 text-center">Qty</th>
                    <th className="px-4 py-2.5 text-right">Tax</th>
                    <th className="px-5 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--bf-border)]">
                  {lines.map((line) => (
                    <tr key={line.id}>
                      <td className="px-5 py-3 font-medium">{line.name}</td>
                      <td className="font-numeric px-4 py-3 text-right text-[var(--bf-text-secondary)]">
                        {formatMoney(line.unitCents)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="mx-auto flex w-fit items-center rounded-md border border-[var(--bf-border)]">
                          <button
                            type="button"
                            aria-label={`Decrease quantity for ${line.name}`}
                            onClick={() => adjustQty(line.id, -1)}
                            className="px-2 py-0.5 text-xs hover:bg-[var(--bf-bg-subtle)]"
                          >
                            −
                          </button>
                          <span className="font-numeric min-w-7 px-2 text-center text-xs">
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity for ${line.name}`}
                            onClick={() => adjustQty(line.id, 1)}
                            className="px-2 py-0.5 text-xs hover:bg-[var(--bf-bg-subtle)]"
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td className="font-numeric px-4 py-3 text-right text-xs text-[var(--bf-text-muted)]">
                        {line.taxable ? `8.25% ${taxInclusive ? 'incl.' : 'excl.'}` : 'Exempt'}
                      </td>
                      <td className="font-numeric px-5 py-3 text-right font-medium">
                        {formatMoney(line.unitCents * line.qty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col justify-between gap-4 border-t border-[var(--bf-border)] bg-[var(--bf-bg)]/60 px-5 py-4 sm:flex-row sm:items-end">
              <p className="font-numeric text-xs text-[var(--bf-text-muted)]">
                {issued
                  ? 'audit_log: invoice.created_from_quotation (Q-0018 → INV-0042)'
                  : 'snapshot: prices & tax rules locked at creation · integer minor units'}
              </p>
              <div className="w-full space-y-1 text-xs sm:w-64">
                <div className="flex justify-between text-[var(--bf-text-secondary)]">
                  <span>Subtotal</span>
                  <span className="font-numeric">{formatMoney(subtotalCents)}</span>
                </div>
                <div className="flex justify-between text-[var(--bf-text-secondary)]">
                  <span>Tax (825 bps)</span>
                  <span className="font-numeric">{formatMoney(taxCents)}</span>
                </div>
                <div className="flex justify-between border-t border-[var(--bf-border)] pt-1.5 text-sm font-semibold">
                  <span>Total</span>
                  <span className="font-numeric text-[var(--bf-brand)]">
                    {formatMoney(totalCents)} USD
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section id="platform" className="mx-auto max-w-6xl px-6 py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-brand)]">
            Unified Platform
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[var(--bf-text)]">
            Built as one operating system, not stitched-together CRUD screens.
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2">
          {CAPABILITIES.map((cap) => (
            <article key={cap.title} className="bf-card flex flex-col justify-between p-6">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
                    {cap.tag}
                  </span>
                  <StatusBadge tone="success">{cap.status}</StatusBadge>
                </div>
                <h3 className="mt-3 text-lg font-semibold text-[var(--bf-text)]">{cap.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--bf-text-secondary)]">
                  {cap.description}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Workflow + Integrity Band */}
      <section id="workflow" className="border-y border-[var(--bf-border)] bg-[var(--bf-surface)] py-16">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
            {[
              { k: '0 floats', v: 'Integer minor-unit accounting' },
              { k: '2 layers', v: 'App scoping + PostgreSQL RLS' },
              { k: 'Append-only', v: 'Trigger-protected audit logs' },
              { k: 'Signed URLs', v: 'Private PDF document storage' },
            ].map((item) => (
              <div key={item.k}>
                <p className="font-numeric text-2xl font-bold text-[var(--bf-text)]">{item.k}</p>
                <p className="mt-1 text-xs text-[var(--bf-text-secondary)]">{item.v}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-6xl px-6 py-20">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-brand)]">
              Pricing
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-[var(--bf-text)]">
              Transparent plans for service businesses.
            </h2>
          </div>

          <div className="inline-flex w-fit rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setBilling('monthly')}
              className={`rounded px-3 py-1.5 ${
                billing === 'monthly'
                  ? 'bg-[var(--bf-brand)] text-white'
                  : 'text-[var(--bf-text-secondary)]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBilling('annual')}
              className={`rounded px-3 py-1.5 ${
                billing === 'annual'
                  ? 'bg-[var(--bf-brand)] text-white'
                  : 'text-[var(--bf-text-secondary)]'
              }`}
            >
              Annual (−20%)
            </button>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {PLANS.map((plan) => {
            const price = billing === 'annual' ? plan.annual : plan.monthly
            return (
              <div
                key={plan.name}
                className={`bf-card flex flex-col justify-between p-6 ${
                  plan.highlighted ? 'border-[var(--bf-brand)] ring-1 ring-[var(--bf-brand)]/20' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold">{plan.name}</h3>
                    {plan.highlighted && <StatusBadge tone="brand">Recommended</StatusBadge>}
                  </div>
                  <p className="mt-1 text-xs text-[var(--bf-text-secondary)]">{plan.description}</p>
                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="font-numeric text-3xl font-bold">${price}</span>
                    <span className="text-xs text-[var(--bf-text-muted)]">/ month</span>
                  </div>
                  <ul className="mt-6 space-y-2.5 border-t border-[var(--bf-border)] pt-5 text-sm text-[var(--bf-text-secondary)]">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--bf-brand)]" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <Link
                  to={isAuthenticated ? '/overview' : '/register'}
                  className={`mt-7 inline-flex w-full items-center justify-center rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                    plan.highlighted
                      ? 'bg-[var(--bf-brand)] text-white hover:bg-[var(--bf-brand-hover)]'
                      : 'border border-[var(--bf-border-strong)] bg-[var(--bf-bg)] text-[var(--bf-text)] hover:bg-[var(--bf-bg-subtle)]'
                  }`}
                >
                  Start {plan.name}
                </Link>
              </div>
            )
          })}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[var(--bf-border)] bg-[var(--bf-surface)] py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-6 w-6" />
            <span className="text-sm font-bold">BizFlow</span>
            <span className="text-xs text-[var(--bf-text-muted)]">
              · Business Operating Platform
            </span>
          </div>
          <div className="flex items-center gap-5 text-xs text-[var(--bf-text-secondary)]">
            <Link to="/design-guidelines" className="hover:text-[var(--bf-text)]">
              Design Guidelines
            </Link>
            <a href="#pricing" className="hover:text-[var(--bf-text)]">
              Pricing
            </a>
            <Link to="/login" className="hover:text-[var(--bf-text)]">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
