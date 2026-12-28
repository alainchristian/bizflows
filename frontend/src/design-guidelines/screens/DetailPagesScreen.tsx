import { Button } from '@radix-ui/themes'
import { PageHeader } from '../../components/PageHeader.tsx'
import { StatusBadge } from '../../components/StatusBadge.tsx'

export function DetailPagesScreen() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Screen 06 · Record Views"
        title="Detail Page Guidelines"
        description="Structured two-column detail layout pairing primary document or customer records with contextual metadata, related records, and activity history."
      />

      {/* Invoice + Activity Split Reference */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="bf-card overflow-hidden lg:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--bf-border)] px-6 py-5">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="font-numeric text-lg font-semibold">INV-0042</h2>
                <StatusBadge tone="brand">Sent</StatusBadge>
              </div>
              <p className="mt-1 text-xs text-[var(--bf-text-muted)]">
                Northwind Architecture Studio · Issued Dec 18, 2026 · Due Jan 01, 2027
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="2" variant="outline" color="gray">
                Download PDF
              </Button>
              <Button size="2">Send Reminder</Button>
            </div>
          </div>

          <div className="p-6">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--bf-border)] text-[11px] uppercase tracking-wider text-[var(--bf-text-muted)]">
                  <th className="pb-2.5 font-semibold">Line Item</th>
                  <th className="pb-2.5 text-right font-semibold">Qty</th>
                  <th className="pb-2.5 text-right font-semibold">Tax</th>
                  <th className="pb-2.5 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bf-border)]">
                <tr>
                  <td className="py-3 font-medium">Design System Architecture</td>
                  <td className="font-numeric py-3 text-right">1</td>
                  <td className="font-numeric py-3 text-right text-[var(--bf-text-muted)]">8.25%</td>
                  <td className="font-numeric py-3 text-right">$4,800.00</td>
                </tr>
                <tr>
                  <td className="py-3 font-medium">Frontend Implementation</td>
                  <td className="font-numeric py-3 text-right">24</td>
                  <td className="font-numeric py-3 text-right text-[var(--bf-text-muted)]">8.25%</td>
                  <td className="font-numeric py-3 text-right">$4,440.00</td>
                </tr>
              </tbody>
            </table>

            <div className="mt-5 flex flex-col items-end gap-1 border-t border-[var(--bf-border)] pt-4 text-sm">
              <div className="flex w-56 justify-between text-[var(--bf-text-secondary)]">
                <span>Subtotal</span>
                <span className="font-numeric">$9,240.00</span>
              </div>
              <div className="flex w-56 justify-between text-[var(--bf-text-secondary)]">
                <span>Tax (8.25%)</span>
                <span className="font-numeric">$762.30</span>
              </div>
              <div className="mt-1 flex w-56 justify-between border-t border-[var(--bf-border)] pt-2 font-semibold">
                <span>Total Due</span>
                <span className="font-numeric">$10,002.30 USD</span>
              </div>
            </div>
          </div>
        </section>

        {/* Contextual Sidebar */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="bf-card p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
              Related Records
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm">
              <li className="flex items-center justify-between">
                <span className="text-[var(--bf-text-secondary)]">Source Quotation</span>
                <span className="font-numeric font-medium text-[var(--bf-brand)]">Q-0018</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="text-[var(--bf-text-secondary)]">Credit Notes</span>
                <span className="font-numeric">0 issued</span>
              </li>
            </ul>
          </div>

          <div className="bf-card p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
              Activity History
            </h3>
            <ol className="mt-3 space-y-3 border-l border-[var(--bf-border)] pl-4 text-xs">
              <li>
                <p className="font-medium text-[var(--bf-text)]">Invoice emailed with PDF</p>
                <p className="font-numeric text-[var(--bf-text-muted)]">Dec 18, 14:22</p>
              </li>
              <li>
                <p className="font-medium text-[var(--bf-text)]">Converted from Q-0018</p>
                <p className="font-numeric text-[var(--bf-text-muted)]">Dec 18, 14:20</p>
              </li>
            </ol>
          </div>
        </aside>
      </div>
    </div>
  )
}
