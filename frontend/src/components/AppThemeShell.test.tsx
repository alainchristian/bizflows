import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useThemeStore } from '../stores/theme-store.ts'
import { AppThemeShell } from './AppThemeShell.tsx'

describe('AppThemeShell (REVIEW-014 note fix)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    useThemeStore.setState({ mode: 'light' })
    document.documentElement.classList.remove('dark')
  })

  it('uses device light mode on /d/:token with no outer .dark class even when app theme is dark', () => {
    useThemeStore.setState({ mode: 'dark' })
    document.documentElement.classList.add('dark')
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    )

    const { container } = render(
      <MemoryRouter initialEntries={['/d/some-share-token']}>
        <AppThemeShell>
          <div>Public content</div>
        </AppThemeShell>
      </MemoryRouter>,
    )

    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(container.querySelector('.radix-themes.dark')).toBeNull()
    expect(container.querySelector('.radix-themes.light')).not.toBeNull()
    expect(useThemeStore.getState().mode).toBe('dark')
  })

  it('keeps the saved dark app theme on regular app routes', () => {
    useThemeStore.setState({ mode: 'dark' })
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    )

    const { container } = render(
      <MemoryRouter initialEntries={['/quotations']}>
        <AppThemeShell>
          <div>App content</div>
        </AppThemeShell>
      </MemoryRouter>,
    )

    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(container.querySelector('.radix-themes.dark')).not.toBeNull()
  })
})
