import { Theme } from '@radix-ui/themes'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ShareLinkPanel } from './ShareLinkPanel.tsx'

function renderPanel(url = 'http://192.168.1.50:5173/d/abc123token') {
  return render(
    <Theme>
      <ShareLinkPanel
        url={url}
        canWrite={true}
        revoking={false}
        onRevoke={vi.fn()}
      />
    </Theme>,
  )
}

describe('ShareLinkPanel (REVIEW-014 G1)', () => {
  it('shows "Copied" only after navigator.clipboard.writeText resolves', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    renderPanel('https://app.example.com/d/real-copy-token')

    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('https://app.example.com/d/real-copy-token')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(screen.queryByText(/Could not copy automatically/i)).not.toBeInTheDocument()
  })

  it('does not show "Copied" when clipboard is unavailable, explains the failure, and selects the link text', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    })

    renderPanel('http://192.168.1.50:5173/d/no-clipboard-token')

    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/Could not copy automatically/i)
    expect(window.getSelection()?.toString()).toBe('http://192.168.1.50:5173/d/no-clipboard-token')
  })

  it('does not show "Copied" when writeText rejects, explains the failure, and selects the link text', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'))
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    renderPanel('https://app.example.com/d/rejected-copy-token')

    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await screen.findByRole('status')).toHaveTextContent(/Could not copy automatically/i)
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument()
    expect(window.getSelection()?.toString()).toBe('https://app.example.com/d/rejected-copy-token')
  })
})
