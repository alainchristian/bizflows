import { Button, TextField } from '@radix-ui/themes'
import { PageHeader } from '../../components/PageHeader.tsx'
import { StatusBadge } from '../../components/StatusBadge.tsx'
import { useThemeStore } from '../../stores/theme-store.ts'

export function DarkThemeScreen() {
  const mode = useThemeStore((s) => s.mode)
  const toggleMode = useThemeStore((s) => s.toggleMode)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Screen 08 · Theme Parity"
        title="Dark Theme Specification"
        description="Deep slate-obsidian surfaces (#0B0F17 / #131A26), crisp #1E293B borders, high-contrast foreground text, and calibrated semantic tints."
        actions={
          <Button variant="outline" color="gray" onClick={toggleMode}>
            Active app theme: {mode} (toggle)
          </Button>
        }
      />

      {/* Forced dark canvas preview so it's inspectable regardless of current global theme */}
      <div className="dark rounded-xl border border-[#1E293B] bg-[#0B0F17] p-6 text-[#F8FAFC] shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E293B] pb-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[#3B82F6]">
              Dark Surface Preview
            </p>
            <h2 className="mt-1 text-xl font-semibold text-[#F8FAFC]">Invoices & Cashflow</h2>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" color="gray">
              Export
            </Button>
            <Button>New invoice</Button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            { label: 'Total Billed', val: '$34,500.00', tone: 'text-[#F8FAFC]' },
            { label: 'Collected', val: '$28,900.00', tone: 'text-[#22C55E]' },
            { label: 'Overdue', val: '$1,450.00', tone: 'text-[#EF4444]' },
          ].map((k) => (
            <div key={k.label} className="rounded-lg border border-[#1E293B] bg-[#131A26] p-4">
              <p className="text-xs text-[#94A3B8]">{k.label}</p>
              <p className={`font-numeric mt-1.5 text-xl font-semibold ${k.tone}`}>{k.val}</p>
            </div>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-[#1E293B] bg-[#131A26] p-4">
            <p className="text-xs font-semibold text-[#CBD5E1]">Dark Mode Badges & Inputs</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <StatusBadge tone="neutral">Draft</StatusBadge>
              <StatusBadge tone="brand">Sent</StatusBadge>
              <StatusBadge tone="success">Paid</StatusBadge>
              <StatusBadge tone="warning">Pending</StatusBadge>
              <StatusBadge tone="danger">Overdue</StatusBadge>
            </div>
            <div className="mt-4">
              <TextField.Root placeholder="Search invoices in dark mode..." />
            </div>
          </div>

          <div className="rounded-lg border border-[#1E293B] bg-[#131A26] p-4">
            <p className="text-xs font-semibold text-[#CBD5E1]">Contrast Tokens</p>
            <ul className="font-numeric mt-3 space-y-1.5 text-xs text-[#94A3B8]">
              <li>Background canvas: #0B0F17</li>
              <li>Elevated surface: #131A26</li>
              <li>Subtle hairline border: #1E293B</li>
              <li>Primary foreground: #F8FAFC (15.4:1)</li>
              <li>Brand cobalt dark: #3B82F6</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
