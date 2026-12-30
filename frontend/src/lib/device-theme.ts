import { useEffect, useState } from 'react'
import type { ThemeMode } from '../stores/theme-store.ts'

export function readDeviceColorScheme(): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light'
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/**
 * Reactively tracks the visitor's OS/browser `prefers-color-scheme` setting
 * without reading, mutating, or saving the app's persisted theme store.
 */
export function useDeviceColorScheme(): ThemeMode {
  const [mode, setMode] = useState<ThemeMode>(readDeviceColorScheme)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      setMode(event.matches ? 'dark' : 'light')
    }
    mql.addEventListener?.('change', onChange)
    return () => {
      mql.removeEventListener?.('change', onChange)
    }
  }, [])

  return mode
}
