import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'
import { IconArrowRight, IconCheck } from '../components/Icons.tsx'
import { useAuthStore } from '../stores/auth-store.ts'

interface DemoLine {
  id: string
  name: string
  unitCents: number
  qty: number
  taxable: boolean
}

const INITIAL_LINES: DemoLine[] = [
  { id: 'audit', name: 'Design System & Brand Audit', unitCents: 420000, qty: 1, taxable: true },
  { id: 'eng', name: 'Frontend Engineering (Hours)', unitCents: 18500, qty: 24, taxable: true },
  { id: 'retainer', name: 'Advisory Retainer (Exempt)', unitCents: 120000, qty: 1, taxable: false },
]

const TAX_BPS = 825 // 8.25%

function formatMoney(cents: number): string {
  const dollars = (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `$${dollars}`
}

const PRINCIPLES = [
  {
    numeral: 'I.',
    label: 'CRM · PIPELINE',
    title: 'Leads graduate into customers without re-entering a single field.',
    body: 'Track every inquiry by source and status. One conversion establishes the client record with contacts, timestamped notes, and full document history.',
    spec: 'new → contacted → qualified → converted',
  },
  {
    numeral: 'II.',
    label: 'TAX · SNAPSHOTTING',
    title: 'Rates and unit prices freeze the moment a document is issued.',
    body: 'Change a service fee or VAT rule next quarter without corrupting last quarter’s quotes. Every line stores its exact unit amount, basis-point rate, and inclusive/exclusive breakdown.',
    spec: 'integer minor units · 0 floating-point drift',
  },
  {
    numeral: 'III.',
    label: 'INVOICING · AUDIT',
    title: 'Gap-free numbering and non-destructive credit notes.',
    body: 'Sequential invoice numbers hold under concurrent team activity. Overdue invoices transition automatically on schedule, and adjustments happen via linked credit notes—never silent edits.',
    spec: 'SELECT ... FOR UPDATE · append-only audit_logs',
  },
  {
    numeral: 'IV.',
    label: 'ISOLATION · RBAC',
    title: 'Multi-organization workspaces enforced at the database layer.',
    body: 'Switch between legal entities from one login. Owners and Admins govern tax rules and voiding; Members run daily sales—backed by PostgreSQL Row-Level Security.',
    spec: 'Owner / Admin / Member · FORCE ROW LEVEL SECURITY',
  },
]

const LIFECYCLE_STAGES = [
  { code: '01', name: 'Lead', states: 'new · contacted · qualified' },
  { code: '02', name: 'Customer', states: 'contacts · notes · history' },
  { code: '03', name: 'Quotation', states: 'draft → sent → accepted' },
  { code: '04', name: 'Invoice', states: 'draft → sent → overdue → paid' },
  { code: '05', name: 'Credit Note', states: 'linked adjustment · immutable' },
]

const PLANS = [
  {
    name: 'Solo',
    audience: 'Independent consultants & freelancers',
    monthly: 19,
    annual: 15,
    seats: '1 seat · 1 organization',
    featured: false,
    items: [
      'Unlimited leads & customer records',
      'Catalog items & basis-point tax rules',
      'Quotations & invoices with signed PDF delivery',
    ],
  },
  {
    name: 'Studio',
    audience: 'Small service teams & agencies',
    monthly: 49,
    annual: 39,
    seats: 'Up to 10 seats · RBAC roles',
    featured: true,
    items: [
      'Everything in Solo',
      'One-click quotation-to-invoice conversion',
      'Credit notes, overdue scheduler & audit trail',
    ],
  },
  {
    name: 'Business',
    audience: 'Multi-entity consultancies',
    monthly: 119,
    annual: 95,
    seats: 'Unlimited seats · multi-org',
    featured: false,
    items: [
      'Everything in Studio',
      'Multiple isolated organizations per account',
      'Custom invoice prefixes & priority onboarding',
    ],
  },
]

export function HomePage() {
  const isAuthenticated = useAuthStore((state) => state.accessToken !== null)
  const [lines, setLines] = useState<DemoLine[]>(INITIAL_LINES)
  const [taxInclusive, setTaxInclusive] = useState(false)
  const [converted, setConverted] = useState(false)
  const [billing, setBilling] = useState<'annual' | 'monthly'>('annual')

  function adjustQty(id: string, delta: number) {
    setLines((prev) =>
      prev.map((line) => (line.id === id ? { ...line, qty: Math.max(1, line.qty + delta) } : line)),
    )
  }

  // Exact integer-cent tax calculation matching backend TaxCalculationService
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
    <div className="min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)]">
      {/* Press metadata strip */}
      <div className="border-b border-[var(--color-hairline)] bg-[var(--color-paper-subtle)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-6 py-2 font-numeric text-[10px] uppercase tracking-[0.18em] text-[var(--color-ink-secondary)]">
          <span>VOL. I · EDITION 09 · BIZFLOW LEDGER</span>
          <span className="hidden sm:inline">
            CRM · QUOTATIONS · INVOICING · INTEGER MINOR UNITS · POSTGRESQL RLS
          </span>
        </div>
      </div>

      {/* Masthead navigation */}
      <header className="sticky top-0 z-30 border-b border-[var(--color-ink)] bg-[var(--color-paper)]/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-3 text-[var(--color-ink)] no-underline">
            <BrandMark className="h-7 w-7" />
            <span className="text-base font-bold tracking-tight">BizFlow</span>
          </Link>

          <nav className="hidden items-center gap-8 font-numeric text-xs uppercase tracking-[0.14em] text-[var(--color-ink-secondary)] md:flex">
            <a href="#ledger" className="transition-colors hover:text-[var(--color-ink)]">
              01 Ledger
            </a>
            <a href="#principles" className="transition-colors hover:text-[var(--color-ink)]">
              02 Principles
            </a>
            <a href="#lifecycle" className="transition-colors hover:text-[var(--color-ink)]">
              03 Lifecycle
            </a>
            <a href="#pricing" className="transition-colors hover:text-[var(--color-ink)]">
              04 Rate Card
            </a>
          </nav>

          <div className="flex items-center gap-3">
            {isAuthenticated ? (
              <Link
                to="/overview"
                className="inline-flex items-center gap-2 bg-[var(--color-ink)] px-4 py-2 text-xs font-medium uppercase tracking-[0.12em] text-[var(--color-paper)] transition-colors hover:bg-[var(--color-vermilion)]"
              >
                Open workspace
                <IconArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3 py-2 font-numeric text-xs uppercase tracking-[0.12em] text-[var(--color-ink)] transition-colors hover:text-[var(--color-vermilion)]"
                >
                  Log in
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 bg-[var(--color-ink)] px-4 py-2 font-numeric text-xs uppercase tracking-[0.12em] text-[var(--color-paper)] transition-colors hover:bg-[var(--color-vermilion)]"
                >
                  Start ledger
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Broadsheet Hero */}
      <section className="swiss-hairline-grid border-b-2 border-[var(--color-ink)]">
        <div className="mx-auto max-w-7xl px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          {/* Full-width oversized editorial headline */}
          <div className="grid grid-cols-1 items-end gap-6 pb-8 lg:grid-cols-12">
            <div className="lg:col-span-9">
              <p className="font-numeric text-[11px] uppercase tracking-[0.2em] text-[var(--color-vermilion)]">
                Business Management for Service Studios & Consultancies
              </p>
              <h1 className="font-editorial mt-4 text-6xl leading-[0.94] text-[var(--color-ink)] sm:text-7xl lg:text-[86px]">
                The ledger for studios that{' '}
                <em className="italic text-[var(--color-vermilion)]">bill</em> with discipline.
              </h1>
            </div>
            <div className="lg:col-span-3 lg:text-right">
              <p className="font-numeric text-[11px] uppercase leading-relaxed tracking-[0.14em] text-[var(--color-ink-muted)]">
                One workspace for
                <br />
                Leads · Customers · Tax
                <br />
                Quotations · Invoices
              </p>
            </div>
          </div>

          <div className="press-double-rule" />

          {/* Asymmetric 12-column broadsheet body */}
          <div id="ledger" className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left standfirst column */}
            <div className="flex flex-col justify-between border-b border-[var(--color-ink)] py-8 lg:col-span-4 lg:border-r lg:border-b-0 lg:pr-8">
              <div>
                <p className="text-base leading-relaxed text-[var(--color-ink)]">
                  Replace fragile spreadsheets and disconnected proposal tools with a single
                  multi-tenant platform engineered like an accounting system.
                </p>
                <p className="mt-4 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
                  Adjust quantities or toggle inclusive vs. exclusive tax in the live specimen on
                  the right—every figure is computed in integer cents, the exact way BizFlow stores
                  your books.
                </p>

                <div className="mt-7 flex flex-col gap-2.5 sm:flex-row lg:flex-col">
                  <Link
                    to={isAuthenticated ? '/overview' : '/register'}
                    className="inline-flex items-center justify-between bg-[var(--color-vermilion)] px-5 py-3.5 text-sm font-medium text-white transition-colors hover:bg-[var(--color-vermilion-hover)]"
                  >
                    <span>{isAuthenticated ? 'Open your workspace' : 'Create your workspace'}</span>
                    <IconArrowRight className="h-4 w-4" />
                  </Link>
                  <a
                    href="#principles"
                    className="inline-flex items-center justify-between border border-[var(--color-ink)] bg-[var(--color-surface)] px-5 py-3 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-paper-subtle)]"
                  >
                    <span>Read the architecture</span>
                    <span className="font-numeric text-xs">↓</span>
                  </a>
                </div>
              </div>

              <dl className="mt-10 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-[var(--color-hairline)] pt-6">
                <div>
                  <dt className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                    Money math
                  </dt>
                  <dd className="font-numeric mt-0.5 text-sm font-medium">Integer cents</dd>
                </div>
                <div>
                  <dt className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                    Tenant wall
                  </dt>
                  <dd className="font-numeric mt-0.5 text-sm font-medium">PostgreSQL RLS</dd>
                </div>
                <div>
                  <dt className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                    History
                  </dt>
                  <dd className="font-numeric mt-0.5 text-sm font-medium">Append-only log</dd>
                </div>
                <div>
                  <dt className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                    Documents
                  </dt>
                  <dd className="font-numeric mt-0.5 text-sm font-medium">Signed PDFs</dd>
                </div>
              </dl>
            </div>

            {/* Right interactive Financial Press Specimen */}
            <div className="py-8 lg:col-span-8 lg:pl-8">
              <div className="border border-[var(--color-ink)] bg-[var(--color-surface)]">
                {/* Specimen toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-ink)] bg-[var(--color-paper-subtle)] px-5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="inline-block h-2 w-2 bg-[var(--color-vermilion)]" />
                    <span className="font-numeric text-[11px] font-medium uppercase tracking-[0.16em]">
                      LIVE SPECIMEN · {converted ? 'INVOICE INV-0042' : 'QUOTATION Q-0018'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 font-numeric text-[11px]">
                    <button
                      type="button"
                      onClick={() => setTaxInclusive((v) => !v)}
                      className="border border-[var(--color-ink)] bg-[var(--color-surface)] px-2.5 py-1 uppercase tracking-wider transition-colors hover:bg-[var(--color-ink)] hover:text-[var(--color-paper)]"
                    >
                      Tax: {taxInclusive ? 'Inclusive' : 'Exclusive'} (8.25%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setConverted((v) => !v)}
                      className={`border px-2.5 py-1 uppercase tracking-wider transition-colors ${
                        converted
                          ? 'border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-paper)]'
                          : 'border-[var(--color-vermilion)] bg-[var(--color-vermilion)] text-white hover:bg-[var(--color-vermilion-hover)]'
                      }`}
                    >
                      {converted ? '← Back to quote' : 'Issue as INV-0042 →'}
                    </button>
                  </div>
                </div>

                {/* Document meta header */}
                <div className="grid grid-cols-1 gap-4 border-b border-[var(--color-hairline)] px-5 py-4 sm:grid-cols-3">
                  <div>
                    <p className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                      Client
                    </p>
                    <p className="mt-0.5 text-sm font-semibold">Northwind Architecture Studio</p>
                  </div>
                  <div>
                    <p className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                      Status
                    </p>
                    <p className="font-numeric mt-0.5 text-xs font-medium uppercase tracking-wider text-[var(--color-pine)]">
                      {converted ? 'SENT · DUE IN 14 DAYS' : 'ACCEPTED · READY TO BILL'}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                      Document No.
                    </p>
                    <p className="font-numeric mt-0.5 text-sm font-semibold">
                      {converted ? 'INV-0042' : 'Q-0018'}
                    </p>
                  </div>
                </div>

                {/* Interactive line items */}
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--color-ink)] bg-[var(--color-paper)] font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                        <th className="px-5 py-2.5 font-medium">Description</th>
                        <th className="px-3 py-2.5 text-right font-medium">Unit</th>
                        <th className="px-3 py-2.5 text-center font-medium">Qty</th>
                        <th className="px-3 py-2.5 text-right font-medium">Tax Rule</th>
                        <th className="px-5 py-2.5 text-right font-medium">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-hairline)]">
                      {lines.map((line) => (
                        <tr key={line.id}>
                          <td className="px-5 py-3 font-medium text-[var(--color-ink)]">
                            {line.name}
                          </td>
                          <td className="font-numeric px-3 py-3 text-right text-[var(--color-ink-secondary)]">
                            {formatMoney(line.unitCents)}
                          </td>
                          <td className="px-3 py-3">
                            <div className="mx-auto flex w-fit items-center border border-[var(--color-hairline-strong)]">
                              <button
                                type="button"
                                aria-label={`Decrease quantity for ${line.name}`}
                                onClick={() => adjustQty(line.id, -1)}
                                className="px-2 py-0.5 font-numeric hover:bg-[var(--color-paper-subtle)]"
                              >
                                −
                              </button>
                              <span className="font-numeric min-w-7 px-2 text-center">
                                {line.qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase quantity for ${line.name}`}
                                onClick={() => adjustQty(line.id, 1)}
                                className="px-2 py-0.5 font-numeric hover:bg-[var(--color-paper-subtle)]"
                              >
                                +
                              </button>
                            </div>
                          </td>
                          <td className="font-numeric px-3 py-3 text-right text-[var(--color-ink-muted)]">
                            {line.taxable
                              ? `8.25% ${taxInclusive ? 'incl.' : 'excl.'}`
                              : 'Exempt'}
                          </td>
                          <td className="font-numeric px-5 py-3 text-right font-medium">
                            {formatMoney(line.unitCents * line.qty)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Ledger totals & audit footer */}
                <div className="grid grid-cols-1 border-t border-[var(--color-ink)] bg-[var(--color-paper)] sm:grid-cols-12">
                  <div className="border-b border-[var(--color-hairline)] px-5 py-4 sm:col-span-6 sm:border-r sm:border-b-0">
                    <p className="font-numeric text-[10px] uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
                      Audit Trail Entry
                    </p>
                    <p className="font-numeric mt-1.5 text-[11px] leading-relaxed text-[var(--color-ink-secondary)]">
                      {converted
                        ? 'event=invoice.created_from_quotation · ref=Q-0018 → INV-0042 · snapshot=locked'
                        : 'event=quotation.accepted · ref=Q-0018 · pdf=signed_url_ready'}
                    </p>
                  </div>
                  <div className="px-5 py-4 sm:col-span-6">
                    <div className="flex justify-between text-xs text-[var(--color-ink-secondary)]">
                      <span>Taxable subtotal</span>
                      <span className="font-numeric">{formatMoney(subtotalCents)}</span>
                    </div>
                    <div className="mt-1 flex justify-between text-xs text-[var(--color-ink-secondary)]">
                      <span>Tax ({taxInclusive ? 'backed out' : 'added'} · 825 bps)</span>
                      <span className="font-numeric">{formatMoney(taxCents)}</span>
                    </div>
                    <div className="mt-2.5 flex justify-between border-t border-[var(--color-ink)] pt-2 text-sm font-semibold">
                      <span>Grand Total</span>
                      <span className="font-numeric text-[var(--color-vermilion)]">
                        {formatMoney(totalCents)} USD
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Ruled Editorial Manifesto (Not a 2x2 card grid) */}
      <section id="principles" className="mx-auto max-w-7xl px-6 py-20 lg:py-24">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <div className="lg:sticky lg:top-24">
              <p className="font-numeric text-[11px] uppercase tracking-[0.2em] text-[var(--color-vermilion)]">
                02 · Principles
              </p>
              <h2 className="font-editorial mt-3 text-4xl leading-[1.02] text-[var(--color-ink)] sm:text-5xl">
                Four disciplines, zero enterprise bloat.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
                Every table, calculation, and permission boundary is built for small service
                businesses that want software as dependable as their own craft.
              </p>
            </div>
          </div>

          <div className="border-t-2 border-[var(--color-ink)] lg:col-span-8">
            {PRINCIPLES.map((item) => (
              <article
                key={item.numeral}
                className="grid grid-cols-1 gap-4 border-b border-[var(--color-ink)] py-8 sm:grid-cols-12"
              >
                <div className="sm:col-span-2">
                  <span className="font-editorial text-4xl leading-none text-[var(--color-vermilion)]">
                    {item.numeral}
                  </span>
                </div>
                <div className="sm:col-span-10">
                  <p className="font-numeric text-[10px] uppercase tracking-[0.18em] text-[var(--color-ink-muted)]">
                    {item.label}
                  </p>
                  <h3 className="mt-1.5 text-xl font-semibold tracking-tight text-[var(--color-ink)]">
                    {item.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
                    {item.body}
                  </p>
                  <p className="font-numeric mt-4 inline-block border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] text-[var(--color-ink-secondary)]">
                    {item.spec}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Press-Ink Architectural Lifecycle Spread */}
      <section
        id="lifecycle"
        className="border-y-2 border-[var(--color-ink)] bg-[var(--color-ink)] py-20 text-[var(--color-paper)]"
      >
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-col justify-between gap-4 border-b border-white/15 pb-8 md:flex-row md:items-end">
            <div>
              <p className="font-numeric text-[11px] uppercase tracking-[0.2em] text-[#e87c67]">
                03 · Document Lifecycle
              </p>
              <h2 className="font-editorial mt-2 text-4xl leading-none text-white sm:text-5xl">
                One unbroken chain of custody.
              </h2>
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-[#b9b4aa]">
              State machines are enforced in the service layer—not just hidden behind disabled
              buttons—so financial documents never enter impossible states.
            </p>
          </div>

          <div className="grid grid-cols-1 divide-y divide-white/15 border-b border-white/15 md:grid-cols-5 md:divide-x md:divide-y-0">
            {LIFECYCLE_STAGES.map((stage) => (
              <div key={stage.code} className="py-6 md:px-5 md:first:pl-0 md:last:pr-0">
                <span className="font-numeric text-xs text-[#e87c67]">{stage.code}</span>
                <h3 className="font-editorial mt-2 text-3xl text-white">{stage.name}</h3>
                <p className="font-numeric mt-3 text-[11px] leading-relaxed text-[#b9b4aa]">
                  {stage.states}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Ruled Financial Rate Card (Pricing) */}
      <section id="pricing" className="mx-auto max-w-7xl px-6 py-20 lg:py-24">
        <div className="flex flex-col justify-between gap-6 pb-8 md:flex-row md:items-end">
          <div>
            <p className="font-numeric text-[11px] uppercase tracking-[0.2em] text-[var(--color-vermilion)]">
              04 · Rate Card
            </p>
            <h2 className="font-editorial mt-2 text-4xl leading-none text-[var(--color-ink)] sm:text-5xl">
              Clear pricing, printed in black and white.
            </h2>
          </div>

          <div className="inline-flex w-fit border border-[var(--color-ink)] bg-[var(--color-surface)] font-numeric text-xs uppercase tracking-wider">
            <button
              type="button"
              onClick={() => setBilling('monthly')}
              className={`px-4 py-2 transition-colors ${
                billing === 'monthly'
                  ? 'bg-[var(--color-ink)] text-[var(--color-paper)]'
                  : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBilling('annual')}
              className={`border-l border-[var(--color-ink)] px-4 py-2 transition-colors ${
                billing === 'annual'
                  ? 'bg-[var(--color-ink)] text-[var(--color-paper)]'
                  : 'text-[var(--color-ink-secondary)] hover:text-[var(--color-ink)]'
              }`}
            >
              Annual (−20%)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[var(--color-ink)] border-2 border-[var(--color-ink)] bg-[var(--color-surface)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {PLANS.map((plan) => {
            const price = billing === 'annual' ? plan.annual : plan.monthly
            return (
              <div
                key={plan.name}
                className={`flex flex-col justify-between p-7 ${
                  plan.featured ? 'bg-[var(--color-paper)]' : ''
                }`}
              >
                <div>
                  <div className="flex items-baseline justify-between border-b border-[var(--color-hairline)] pb-4">
                    <h3 className="font-editorial text-3xl text-[var(--color-ink)]">{plan.name}</h3>
                    {plan.featured && (
                      <span className="font-numeric text-[10px] font-medium uppercase tracking-[0.18em] text-[var(--color-vermilion)]">
                        Standard Choice
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-sm text-[var(--color-ink-secondary)]">{plan.audience}</p>

                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="font-numeric text-4xl font-semibold tracking-tight">
                      ${price}
                    </span>
                    <span className="font-numeric text-xs uppercase tracking-wider text-[var(--color-ink-muted)]">
                      / mo
                    </span>
                  </div>
                  <p className="font-numeric mt-1 text-[11px] text-[var(--color-ink-muted)]">
                    {plan.seats}
                  </p>

                  <ul className="mt-6 space-y-2.5 border-t border-[var(--color-hairline)] pt-5 text-sm text-[var(--color-ink-secondary)]">
                    {plan.items.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-vermilion)]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={isAuthenticated ? '/overview' : '/register'}
                  className={`mt-8 inline-flex w-full items-center justify-between px-4 py-3 font-numeric text-xs uppercase tracking-[0.14em] transition-colors ${
                    plan.featured
                      ? 'bg-[var(--color-vermilion)] text-white hover:bg-[var(--color-vermilion-hover)]'
                      : 'border border-[var(--color-ink)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-[var(--color-paper)]'
                  }`}
                >
                  <span>Start {plan.name}</span>
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )
          })}
        </div>
      </section>

      {/* Broadsheet Footer */}
      <footer className="mx-auto max-w-7xl px-6 pb-12">
        <div className="press-double-rule" />
        <div className="flex flex-col items-start justify-between gap-4 pt-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <BrandMark className="h-6 w-6" />
            <span className="text-sm font-bold">BizFlow</span>
            <span className="font-numeric text-[11px] uppercase tracking-wider text-[var(--color-ink-muted)]">
              · Calm Financial Operations
            </span>
          </div>
          <div className="flex items-center gap-6 font-numeric text-[11px] uppercase tracking-wider text-[var(--color-ink-secondary)]">
            <a href="#ledger" className="hover:text-[var(--color-ink)]">
              Ledger
            </a>
            <a href="#principles" className="hover:text-[var(--color-ink)]">
              Principles
            </a>
            <a href="#pricing" className="hover:text-[var(--color-ink)]">
              Rate Card
            </a>
            <Link to="/login" className="hover:text-[var(--color-ink)]">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
