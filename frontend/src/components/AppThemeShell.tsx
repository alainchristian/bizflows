import { Theme } from '@radix-ui/themes'
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useDeviceColorScheme } from '../lib/device-theme.ts'
import { useThemeStore } from '../stores/theme-store.ts'

/**
 * Outer theme wrapper inside `BrowserRouter`.
 * On `/d/:token` (public shared document links), follows the visitor's device
 * `prefers-color-scheme` so even if the app's persisted theme is `'dark'`, a
 * light device sees light mode with no outer `.dark` class wrapping the page.
 * Never modifies or persists `useThemeStore`.
 */
export function AppThemeShell({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  const isPublicShareRoute = location.pathname.startsWith('/d/')
  const appMode = useThemeStore((state) => state.mode)
  const deviceMode = useDeviceColorScheme()
  const effectiveMode = isPublicShareRoute ? deviceMode : appMode

  useEffect(() => {
    const root = document.documentElement
    if (effectiveMode === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
  }, [effectiveMode])

  return (
    <Theme
      appearance={effectiveMode}
      accentColor="blue"
      grayColor="slate"
      radius="medium"
      scaling="100%"
    >
      {children}
    </Theme>
  )
}
