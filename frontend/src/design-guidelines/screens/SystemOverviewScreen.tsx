import { BrandMark } from '../../components/BrandMark.tsx'
import {
  IconAccount,
  IconArrowRight,
  IconBell,
  IconCatalog,
  IconCheck,
  IconCustomers,
  IconDownload,
  IconFilter,
  IconInvoices,
  IconLeads,
  IconMoon,
  IconOverview,
  IconPlus,
  IconQuotations,
  IconSearch,
  IconSidebar,
  IconSun,
  IconTax,
  IconTeam,
} from '../../components/Icons.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'

const BRAND_COLORS = [
  { name: 'Primary', hex: '#2563EB', token: '--bf-brand', swatch: 'bg-[#2563EB]' },
  { name: 'Primary Hover', hex: '#1D4ED8', token: '--bf-brand-hover', swatch: 'bg-[#1D4ED8]' },
  { name: 'Primary Soft', hex: '#EFF6FF', token: '--bf-brand-soft', swatch: 'bg-[#EFF6FF] border border-slate-200' },
  { name: 'Primary Border', hex: '#BFDBFE', token: '--bf-brand-border', swatch: 'bg-[#BFDBFE]' },
]

const SEMANTIC_COLORS = [
  { name: 'Success', hex: '#16A34A', token: '--bf-success', swatch: 'bg-[#16A34A]' },
  { name: 'Warning', hex: '#D97706', token: '--bf-warning', swatch: 'bg-[#D97706]' },
  { name: 'Danger', hex: '#DC2626', token: '--bf-danger', swatch: 'bg-[#DC2626]' },
  { name: 'Info', hex: '#0284C7', token: '--bf-info', swatch: 'bg-[#0284C7]' },
]

const NEUTRAL_COLORS = [
  { name: 'Slate 900', hex: '#0F172A', swatch: 'bg-[#0F172A]' },
  { name: 'Slate 700', hex: '#334155', swatch: 'bg-[#334155]' },
  { name: 'Slate 500', hex: '#64748B', swatch: 'bg-[#64748B]' },
  { name: 'Slate 300', hex: '#CBD5E1', swatch: 'bg-[#CBD5E1]' },
  { name: 'Slate 200', hex: '#E2E8F0', swatch: 'bg-[#E2E8F0]' },
  { name: 'Slate 50', hex: '#F8FAFC', swatch: 'bg-[#F8FAFC] border border-slate-200' },
  { name: 'White', hex: '#FFFFFF', swatch: 'bg-white border border-slate-200' },
]

const SPACING = [4, 8, 12, 16, 20, 24, 32, 40, 48]

const ICONS = [
  { name: 'Overview', Icon: IconOverview },
  { name: 'Leads', Icon: IconLeads },
  { name: 'Customers', Icon: IconCustomers },
  { name: 'Catalog', Icon: IconCatalog },
  { name: 'Tax', Icon: IconTax },
  { name: 'Quotations', Icon: IconQuotations },
  { name: 'Invoices', Icon: IconInvoices },
  { name: 'Team', Icon: IconTeam },
  { name: 'Account', Icon: IconAccount },
  { name: 'Search', Icon: IconSearch },
  { name: 'Filter', Icon: IconFilter },
  { name: 'Download', Icon: IconDownload },
  { name: 'Plus', Icon: IconPlus },
  { name: 'Arrow', Icon: IconArrowRight },
  { name: 'Check', Icon: IconCheck },
  { name: 'Bell', Icon: IconBell },
  { name: 'Sidebar', Icon: IconSidebar },
  { name: 'Light', Icon: IconSun },
  { name: 'Dark', Icon: IconMoon },
]

export function SystemOverviewScreen() {
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Screen 01 · Foundation"
        title="Design System Overview"
        description="Core visual identity, color tokens, typographic hierarchy, spacing scale, iconography, and grid standards for BizFlow."
      />

      {/* Brand Identity */}
      <section className="bf-card p-6">
        <h2 className="text-sm font-semibold text-[var(--bf-text)]">Brand Identity</h2>
        <div className="mt-4 flex flex-wrap items-center gap-8">
          <div className="flex items-center gap-3">
            <BrandMark className="h-10 w-10" />
            <div>
              <p className="text-lg font-bold tracking-tight">BizFlow</p>
              <p className="text-xs text-[var(--bf-text-muted)]">Business Operating Platform</p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-lg bg-[#0B0F17] px-5 py-3 text-white">
            <BrandMark className="h-8 w-8" />
            <span className="text-base font-bold tracking-tight">BizFlow</span>
            <span className="text-xs text-slate-400">Dark Surface</span>
          </div>
        </div>
      </section>

      {/* Color Palette */}
      <section className="bf-card space-y-6 p-6">
        <h2 className="text-sm font-semibold text-[var(--bf-text)]">Color System</h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div>
            <p className="mb-3 text-xs font-medium text-[var(--bf-text-muted)]">Primary Brand</p>
            <div className="grid grid-cols-4 gap-3">
              {BRAND_COLORS.map((c) => (
                <div key={c.name}>
                  <div className={`h-14 rounded-md ${c.swatch}`} />
                  <p className="mt-1.5 text-xs font-medium">{c.name}</p>
                  <p className="font-numeric text-[11px] text-[var(--bf-text-muted)]">{c.hex}</p>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-3 text-xs font-medium text-[var(--bf-text-muted)]">Semantic</p>
            <div className="grid grid-cols-4 gap-3">
              {SEMANTIC_COLORS.map((c) => (
                <div key={c.name}>
                  <div className={`h-14 rounded-md ${c.swatch}`} />
                  <p className="mt-1.5 text-xs font-medium">{c.name}</p>
                  <p className="font-numeric text-[11px] text-[var(--bf-text-muted)]">{c.hex}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div>
          <p className="mb-3 text-xs font-medium text-[var(--bf-text-muted)]">Neutrals</p>
          <div className="grid grid-cols-4 gap-3 sm:grid-cols-7">
            {NEUTRAL_COLORS.map((c) => (
              <div key={c.name}>
                <div className={`h-12 rounded-md ${c.swatch}`} />
                <p className="mt-1.5 text-xs font-medium">{c.name}</p>
                <p className="font-numeric text-[11px] text-[var(--bf-text-muted)]">{c.hex}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Typography Scale */}
      <section className="bf-card p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--bf-border)] pb-4">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Typography Scale</h2>
          <span className="font-numeric text-xs text-[var(--bf-text-muted)]">
            Inter (UI) · JetBrains Mono (Tabular Financial)
          </span>
        </div>
        <div className="divide-y divide-[var(--bf-border)]">
          {[
            { label: 'Display', spec: '36px / 700 / -0.025em', cls: 'text-4xl font-bold tracking-tight', sample: 'Calm Financial Operations' },
            { label: 'Heading 1', spec: '24px / 600 / -0.02em', cls: 'text-2xl font-semibold tracking-tight', sample: 'Invoices & Billing' },
            { label: 'Heading 2', spec: '18px / 600', cls: 'text-lg font-semibold', sample: 'Recent Transactions' },
            { label: 'Heading 3', spec: '15px / 600', cls: 'text-[15px] font-semibold', sample: 'Tax Rule Configuration' },
            { label: 'Body', spec: '14px / 400', cls: 'text-sm text-[var(--bf-text-secondary)]', sample: 'Prices and tax rates are snapshotted at creation so historical records never drift.' },
            { label: 'Caption / Label', spec: '12px / 500', cls: 'text-xs font-medium text-[var(--bf-text-muted)]', sample: 'Updated 4 minutes ago · Organization USD' },
            { label: 'Financial Numeric', spec: '14px / JetBrains Mono / tabular-nums', cls: 'font-numeric text-sm font-semibold', sample: '$14,240.00 USD · INV-0042 · 8.25%' },
          ].map((row) => (
            <div key={row.label} className="grid grid-cols-1 items-baseline gap-2 py-3.5 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <p className="text-xs font-semibold text-[var(--bf-text)]">{row.label}</p>
                <p className="font-numeric text-[11px] text-[var(--bf-text-muted)]">{row.spec}</p>
              </div>
              <div className={`sm:col-span-9 ${row.cls}`}>{row.sample}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Spacing, Radii & Shadows */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="bf-card p-6">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Spacing Scale (4px Base)</h2>
          <div className="mt-4 space-y-2.5">
            {SPACING.map((px) => (
              <div key={px} className="flex items-center gap-3">
                <span className="font-numeric w-10 text-xs text-[var(--bf-text-muted)]">{px}px</span>
                <div className="h-3 rounded-xs bg-[var(--bf-brand)]" style={{ width: `${px * 3}px` }} />
              </div>
            ))}
          </div>
        </section>

        <section className="bf-card space-y-5 p-6">
          <div>
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Border Radius Standards</h2>
            <div className="mt-3 grid grid-cols-3 gap-3">
              {[
                { name: 'Inputs & Buttons', val: '6px', cls: 'rounded-md' },
                { name: 'Cards & Tables', val: '8px', cls: 'rounded-lg' },
                { name: 'Modals & Drawers', val: '12px', cls: 'rounded-xl' },
              ].map((r) => (
                <div key={r.name} className={`border border-[var(--bf-border-strong)] bg-[var(--bf-bg)] p-3 ${r.cls}`}>
                  <p className="font-numeric text-xs font-semibold">{r.val}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--bf-text-muted)]">{r.name}</p>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--bf-text)]">Elevation Shadows</h2>
            <div className="mt-3 grid grid-cols-3 gap-3">
              {[
                { name: 'XS · Card', shadow: 'var(--bf-shadow-xs)' },
                { name: 'SM · Popover', shadow: 'var(--bf-shadow-sm)' },
                { name: 'MD · Overlay', shadow: 'var(--bf-shadow-md)' },
              ].map((s) => (
                <div
                  key={s.name}
                  style={{ boxShadow: s.shadow }}
                  className="rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)] p-3 text-xs font-medium"
                >
                  {s.name}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Iconography & 12-Col Grid */}
      <section className="bf-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">Iconography</h2>
          <span className="font-numeric text-xs text-[var(--bf-text-muted)]">
            20×20px grid · 1.65px stroke · rounded joins
          </span>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-3 sm:grid-cols-6 md:grid-cols-10">
          {ICONS.map(({ name, Icon }) => (
            <div
              key={name}
              className="flex flex-col items-center gap-1.5 rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] p-3 text-[var(--bf-text-secondary)]"
            >
              <Icon className="h-5 w-5" />
              <span className="text-[10px]">{name}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="bf-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--bf-text)]">12-Column Layout Grid</h2>
          <span className="font-numeric text-xs text-[var(--bf-text-muted)]">
            max-w-6xl · 24px gutters
          </span>
        </div>
        <div className="mt-4 grid grid-cols-12 gap-2">
          {Array.from({ length: 12 }, (_, i) => (
            <div
              key={i}
              className="font-numeric flex h-10 items-center justify-center rounded bg-[var(--bf-brand-soft)] text-xs font-medium text-[var(--bf-brand)]"
            >
              {i + 1}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
