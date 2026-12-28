import type { ReactNode } from 'react'

export interface PageHeaderProps {
  title: string
  description?: string
  eyebrow?: string
  actions?: ReactNode
}

export function PageHeader({ title, description, eyebrow, actions }: PageHeaderProps) {
  return (
    <div className="border-b-2 border-[var(--color-ink)] pb-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {eyebrow && (
            <p className="font-numeric mb-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-[var(--color-vermilion)]">
              {eyebrow}
            </p>
          )}
          <h1 className="font-editorial text-4xl leading-none text-[var(--color-ink)] sm:text-[42px]">
            {title}
          </h1>
          {description && (
            <p className="mt-2 max-w-xl text-sm text-[var(--color-ink-secondary)]">
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2.5">{actions}</div>}
      </div>
    </div>
  )
}
