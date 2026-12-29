import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { usePlatformAuthStore } from './auth-store.ts'

const navItems = [
  { to: '/platform', label: 'Overview', end: true },
  { to: '/platform/organizations', label: 'Businesses', end: false },
  { to: '/platform/plans', label: 'Plans', end: false },
  { to: '/platform/audit-logs', label: 'Audit Logs', end: false },
]

export function PlatformLayout() {
  const user = usePlatformAuthStore((s) => s.user)
  const clearAuth = usePlatformAuthStore((s) => s.clearAuth)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const handleSignOut = () => {
    setMobileMenuOpen(false)
    clearAuth()
    queryClient.removeQueries({ queryKey: ['platform'] })
    navigate('/platform/login', { replace: true })
  }

  const sidebarContent = (
    <>
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-5">
        <Link to="/platform" className="block" onClick={() => setMobileMenuOpen(false)}>
          <span className="text-xs font-semibold uppercase tracking-widest text-amber-400">
            Admin Console
          </span>
          <div className="mt-1 text-lg font-semibold tracking-tight text-white">
            BizFlow Platform
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white md:hidden"
        >
          ✕
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Platform navigation">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setMobileMenuOpen(false)}
            className={({ isActive }) =>
              `block rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
              }`
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-slate-800 px-4 py-4">
        {user ? (
          <div className="mb-3">
            <div className="truncate text-sm font-medium text-white">{user.fullName}</div>
            <div className="truncate text-xs text-slate-400">{user.email}</div>
          </div>
        ) : null}
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white"
        >
          Sign out
        </button>
      </div>
    </>
  )

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 md:flex-row">
      {/* Mobile top bar (collapses sidebar below md, works cleanly at 390px) */}
      <header className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-4 py-3 text-slate-100 md:hidden">
        <Link to="/platform" className="text-base font-semibold tracking-tight text-white">
          BizFlow Platform
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((open) => !open)}
          aria-expanded={mobileMenuOpen}
          aria-label="Toggle navigation menu"
          className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          {mobileMenuOpen ? 'Close' : 'Menu'}
        </button>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 flex w-64 max-w-[80vw] flex-col bg-slate-950 text-slate-100 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-slate-950 text-slate-100 md:flex">
        {sidebarContent}
      </aside>

      <main className="min-w-0 flex-1 p-4 sm:p-6 md:p-8">
        <div className="mx-auto max-w-5xl">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
