import { Button } from '@radix-ui/themes'
import { useState } from 'react'
import { ConfirmDialog } from './ConfirmDialog.tsx'

interface ShareLinkPanelProps {
  url: string
  canWrite: boolean
  writeDisabledReason?: string
  revoking: boolean
  onRevoke: () => void
}

export function ShareLinkPanel({
  url,
  canWrite,
  writeDisabledReason,
  revoking,
  onRevoke,
}: ShareLinkPanelProps) {
  const [copied, setCopied] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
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
            className="font-numeric mt-1 break-all text-sm text-[var(--bf-text)]"
            data-testid="share-link-url"
          >
            {url}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" color="gray" onClick={() => void handleCopy()}>
            {copied ? 'Copied' : 'Copy link'}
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
