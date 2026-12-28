export interface MetricItem {
  label: string
  value: string
  unit?: string
  detail?: string
  accent?: 'default' | 'vermilion' | 'pine' | 'brand' | 'danger' | 'success' | 'warning'
}

function accentColor(accent?: MetricItem['accent']): string {
  switch (accent) {
    case 'vermilion':
    case 'danger':
      return 'text-[var(--bf-danger)]'
    case 'pine':
    case 'success':
      return 'text-[var(--bf-success)]'
    case 'brand':
      return 'text-[var(--bf-brand)]'
    case 'warning':
      return 'text-[var(--bf-warning)]'
    default:
      return 'text-[var(--bf-text)]'
  }
}

export function MetricStrip({ items }: { items: MetricItem[] }) {
  return (
    <dl className="grid grid-cols-2 divide-y divide-[var(--bf-border)] overflow-hidden rounded-lg border border-[var(--bf-border)] bg-[var(--bf-surface)] shadow-[var(--bf-shadow-xs)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
      {items.map((item) => (
        <div key={item.label} className="px-4 py-3.5 sm:px-5">
          <dt className="text-xs font-medium text-[var(--bf-text-muted)]">{item.label}</dt>
          <dd
            className={`font-numeric mt-1.5 flex items-baseline gap-1.5 text-xl font-semibold tracking-tight ${accentColor(item.accent)}`}
          >
            <span>{item.value}</span>
            {item.unit && (
              <span className="text-[11px] font-medium uppercase text-[var(--bf-text-muted)]">
                {item.unit}
              </span>
            )}
          </dd>
          {item.detail && (
            <p className="mt-1 text-xs text-[var(--bf-text-muted)]">{item.detail}</p>
          )}
        </div>
      ))}
    </dl>
  )
}
