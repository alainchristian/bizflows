import { Button } from '@radix-ui/themes'
import { useEffect } from 'react'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onCancel])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
    >
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
        onClick={onCancel}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-xl border border-[var(--bf-border)] bg-[var(--bf-surface)] p-6 shadow-2xl">
        <h2 className="text-base font-semibold text-[var(--bf-text)]">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--bf-text-secondary)]">
          {description}
        </p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <Button variant="soft" color="gray" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            color={destructive ? 'red' : 'blue'}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Processing...' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
