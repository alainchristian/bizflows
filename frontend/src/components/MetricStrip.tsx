export interface MetricItem {
  label: string
  value: string
  unit?: string
  detail?: string
  accent?: 'default' | 'vermilion' | 'pine'
}

/**
 * Ruled Swiss financial summary bar: sits flush beneath PageHeader with
 * crisp hairline column dividers and tabular numerals.
 */
export function MetricStrip({ items }: { items: MetricItem[] }) {
  return (
    <dl className="grid grid-cols-2 divide-y divide-[var(--color-hairline)] border border-[var(--color-ink)] bg-[var(--color-surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
      {items.map((item) => (
        <div key={item.label} className="px-4 py-3.5 sm:px-5">
          <dt className="font-numeric text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--color-ink-muted)]">
            {item.label}
          </dt>
          <dd
            className={`font-numeric mt-1.5 flex items-baseline gap-1.5 text-xl font-medium tracking-tight ${
              item.accent === 'vermilion'
                ? 'text-[var(--color-vermilion)]'
                : item.accent === 'pine'
                  ? 'text-[var(--color-pine)]'
                  : 'text-[var(--color-ink)]'
            }`}
          >
            <span>{item.value}</span>
            {item.unit && (
              <span className="text-[11px] font-normal uppercase tracking-wider text-[var(--color-ink-muted)]">
                {item.unit}
              </span>
            )}
          </dd>
          {item.detail && (
            <p className="mt-0.5 text-[11px] text-[var(--color-ink-secondary)]">{item.detail}</p>
          )}
        </div>
      ))}
    </dl>
  )
}
