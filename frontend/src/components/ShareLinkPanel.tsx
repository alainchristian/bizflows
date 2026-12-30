import { Button } from '@radix-ui/themes'
import { useRef, useState } from 'react'
import { ConfirmDialog } from './ConfirmDialog.tsx'

interface ShareLinkPanelProps {
  url: string
  canWrite: boolean
  writeDisabledReason?: string
  revoking: boolean
  onRevoke: () => void
}

type CopyStatus = 'idle' | 'copied' | 'failed'

export function ShareLinkPanel({
  url,
  canWrite,
  writeDisabledReason,
  revoking,
  onRevoke,
}: ShareLinkPanelProps) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const urlRef = useRef<HTMLParagraphElement | null>(null)

  const selectUrlText = () => {
    const el = urlRef.current
    if (!el || typeof window === 'undefined' || typeof window.getSelection !== 'function') {
      return
    }
    const selection = window.getSelection()
    if (!selection) return
    const range = document.createRange()
    range.selectNodeContents(el)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  const handleCopy = async () => {
    const writeText = navigator.clipboard?.writeText
    if (typeof writeText !== 'function') {
      setCopyStatus('failed')
      selectUrlText()
      return
    }
    try {
      await writeText.call(navigator.clipboard, url)
      setCopyStatus('copied')
      window.setTimeout(() => {
        setCopyStatus((prev) => (prev === 'copied' ? 'idle' : prev))
      }, 2000)
    } catch {
      setCopyStatus('failed')
      selectUrlText()
    }
  }

  return (
    <>
      <div className="bf-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
            Share link
          </p>
          <p
            ref={urlRef}
            className="font-numeric mt-1 break-all text-sm text-[var(--bf-text)]"
            data-testid="share-link-url"
          >
            {url}
          </p>
          {copyStatus === 'failed' && (
            <p className="mt-1 text-xs text-[var(--bf-text-secondary)]" role="status">
              Could not copy automatically. The link is selected so you can copy it manually.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" color="gray" onClick={() => void handleCopy()}>
            {copyStatus === 'copied' ? 'Copied' : 'Copy link'}
          </Button>
          <Button
            color="red"
            variant="soft"
            onClick={() => setConfirmOpen(true)}
            disabled={revoking || !canWrite}
            title={writeDisabledReason}
          >
            {revoking ? 'Turning off...' : 'Turn off link'}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Turn off share link?"
        description="Anyone with this link will no longer be able to view or download this document. Creating a new link later will generate a different address."
        confirmLabel="Turn off link"
        destructive
        loading={revoking}
        onConfirm={() => {
          setConfirmOpen(false)
          onRevoke()
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  )
}
