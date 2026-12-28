export type StatusTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info'

const TONE_CLASSES: Record<StatusTone, { bg: string; dot: string }> = {
  neutral: {
    bg: 'bg-[var(--bf-bg-subtle)] text-[var(--bf-text-secondary)] border-[var(--bf-border)]',
    dot: 'bg-[var(--bf-text-muted)]',
  },
  brand: {
    bg: 'bg-[var(--bf-brand-soft)] text-[var(--bf-brand)] border-[var(--bf-brand-border)]',
    dot: 'bg-[var(--bf-brand)]',
  },
  success: {
    bg: 'bg-[var(--bf-success-soft)] text-[var(--bf-success)] border-emerald-500/20',
    dot: 'bg-[var(--bf-success)]',
  },
  warning: {
    bg: 'bg-[var(--bf-warning-soft)] text-[var(--bf-warning)] border-amber-500/25',
    dot: 'bg-[var(--bf-warning)]',
  },
  danger: {
    bg: 'bg-[var(--bf-danger-soft)] text-[var(--bf-danger)] border-red-500/25',
    dot: 'bg-[var(--bf-danger)]',
  },
  info: {
    bg: 'bg-[var(--bf-info-soft)] text-[var(--bf-info)] border-sky-500/25',
    dot: 'bg-[var(--bf-info)]',
  },
}

/**
 * Refined dot-indicator status pill matching the enterprise reference gallery.
 */
export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: StatusTone
  children: React.ReactNode
}) {
  const styles = TONE_CLASSES[tone]
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${styles.bg}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${styles.dot}`} aria-hidden="true" />
      <span>{children}</span>
    </span>
  )
}
