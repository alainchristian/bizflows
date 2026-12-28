import { useEffect, type ReactNode } from 'react'

export interface SlideOverProps {
  open: boolean
  onClose: () => void
  eyebrow?: string
  title: string
  description?: string
  children: ReactNode
}

/**
 * Swiss press right-hand drawer: keeps the ledger table undisturbed while
 * creating or editing a record. Mounts children only when open so forms
 * stay clean and accessible to keyboard and test interactions.
 */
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
        className="fixed inset-0 bg-[var(--color-ink)]/30 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l-2 border-[var(--color-ink)] bg-[var(--color-surface)] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--color-ink)] bg-[var(--color-paper)] px-6 py-5">
          <div>
            {eyebrow && (
              <p className="font-numeric text-[10px] font-medium uppercase tracking-[0.18em] text-[var(--color-vermilion)]">
                {eyebrow}
              </p>
            )}
            <h2 className="font-editorial mt-1 text-3xl leading-none text-[var(--color-ink)]">
              {title}
            </h2>
            {description && (
              <p className="mt-1.5 text-xs text-[var(--color-ink-secondary)]">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="font-numeric border border-[var(--color-ink)] px-2.5 py-1 text-xs text-[var(--color-ink)] transition-colors hover:bg-[var(--color-ink)] hover:text-[var(--color-paper)]"
          >
            ESC
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-6">{children}</div>
      </div>
    </div>
  )
}
