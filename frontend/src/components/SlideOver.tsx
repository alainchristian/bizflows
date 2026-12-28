import { useEffect, type ReactNode } from 'react'
import { IconClose } from './Icons.tsx'

export interface SlideOverProps {
  open: boolean
  onClose: () => void
  eyebrow?: string
  title: string
  description?: string
  children: ReactNode
}

export function SlideOver({
  open,
  onClose,
  eyebrow,
  title,
  description,
  children,
}: SlideOverProps) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--bf-border)] bg-[var(--bf-surface)] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--bf-border)] px-6 py-5">
          <div>
            {eyebrow && (
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--bf-brand)]">
                {eyebrow}
              </p>
            )}
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-[var(--bf-text)]">
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-xs text-[var(--bf-text-secondary)]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-md p-1.5 text-[var(--bf-text-muted)] transition-colors hover:bg-[var(--bf-bg-subtle)] hover:text-[var(--bf-text)]"
          >
            <IconClose className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-6">{children}</div>
      </div>
    </div>
  )
}
