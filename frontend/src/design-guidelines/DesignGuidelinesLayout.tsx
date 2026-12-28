import { Link, NavLink, Outlet } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark.tsx'
import { IconMoon, IconSun } from '../components/Icons.tsx'
import { useThemeStore } from '../stores/theme-store.ts'

const SCREENS = [
  { to: '/design-guidelines', end: true, num: '01', label: 'Design System Overview' },
  { to: '/design-guidelines/components', num: '02', label: 'Component Library' },
  { to: '/design-guidelines/dashboard', num: '03', label: 'Dashboard Guidelines' },
  { to: '/design-guidelines/data-management', num: '04', label: 'Data Management & Tables' },
  { to: '/design-guidelines/forms', num: '05', label: 'Forms & Data Entry' },
  { to: '/design-guidelines/detail-pages', num: '06', label: 'Detail Pages' },
  { to: '/design-guidelines/responsive', num: '07', label: 'Responsive Design' },
  { to: '/design-guidelines/dark-theme', num: '08', label: 'Dark Theme' },
]

export function DesignGuidelinesLayout() {
  const mode = useThemeStore((s) => s.mode)
  const toggleMode = useThemeStore((s) => s.toggleMode)

  return (
    <div className="flex min-h-screen bg-[var(--bf-bg)] text-[var(--bf-text)]">
      {/* Dedicated specification sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--bf-border)] bg-[var(--bf-surface)] lg:flex">
        <div className="flex h-14 items-center justify-between border-b border-[var(--bf-border)] px-5">
          <Link to="/design-guidelines" className="flex items-center gap-2.5 text-[var(--bf-text)]">
            <BrandMark className="h-6 w-6" />
            <div className="leading-tight">
              <p className="text-sm font-semibold">BizFlow</p>
              <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--bf-brand)]">
                Design Spec
              </p>
            </div>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <p className="px-2.5 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--bf-text-muted)]">
            Reference Screens (8)
          </p>
          <div className="flex flex-col gap-0.5">
            {SCREENS.map((screen) => (
              <NavLink
                key={screen.to}
                to={screen.to}
                end={screen.end}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-[var(--bf-brand-soft)] text-[var(--bf-brand)]'
                      : 'text-[var(--bf-text-secondary)] hover:bg-[var(--bf-bg-subtle)] hover:text-[var(--bf-text)]'
                  }`
                }
              >
                <span className="font-numeric text-[11px] opacity-70">{screen.num}</span>
                <span>{screen.label}</span>
              </NavLink>
            ))}
          </div>
        </nav>

        <div className="border-t border-[var(--bf-border)] p-4">
          <Link
            to="/overview"
            className="flex w-full items-center justify-center rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-3 py-2 text-xs font-medium text-[var(--bf-text)] transition-colors hover:bg-[var(--bf-bg-subtle)]"
          >
            ← Return to Application
          </Link>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[var(--bf-border)] bg-[var(--bf-surface)]/95 px-6 backdrop-blur-xs">
          <div className="flex items-center gap-3">
            <span className="rounded bg-[var(--bf-brand-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--bf-brand)]">
              Design Guidelines
            </span>
            <span className="hidden text-xs text-[var(--bf-text-muted)] sm:inline">
              Official BizFlow Frontend Specification · Light & Dark Mode
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleMode}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--bf-text)] transition-colors hover:bg-[var(--bf-bg-subtle)]"
            >
              {mode === 'light' ? (
                <>
                  <IconMoon className="h-3.5 w-3.5" /> Dark mode
                </>
              ) : (
                <>
                  <IconSun className="h-3.5 w-3.5" /> Light mode
                </>
              )}
            </button>
            <Link
              to="/"
              className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--bf-text-secondary)] hover:text-[var(--bf-text)]"
            >
              Home
            </Link>
          </div>
        </header>

        {/* Mobile screen switcher */}
        <div className="flex gap-1 overflow-x-auto border-b border-[var(--bf-border)] bg-[var(--bf-surface)] px-4 py-2 lg:hidden">
          {SCREENS.map((screen) => (
            <NavLink
              key={screen.to}
              to={screen.to}
              end={screen.end}
              className={({ isActive }) =>
                `shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${
                  isActive
                    ? 'bg-[var(--bf-brand-soft)] text-[var(--bf-brand)]'
                    : 'text-[var(--bf-text-secondary)]'
                }`
              }
            >
              {screen.num} {screen.label}
            </NavLink>
          ))}
        </div>

        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
