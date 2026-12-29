import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { usePlatformAuthStore } from './auth-store.ts'

const navItems = [
  { to: '/platform', label: 'Overview', end: true },
  { to: '/platform/audit-logs', label: 'Audit Logs', end: false },
]

export function PlatformLayout() {
  const user = usePlatformAuthStore((s) => s.user)
  const clearAuth = usePlatformAuthStore((s) => s.clearAuth)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const handleSignOut = () => {
    clearAuth()
    queryClient.removeQueries({ queryKey: ['platform'] })
    navigate('/platform/login', { replace: true })
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="flex w-64 shrink-0 flex-col bg-slate-950 text-slate-100">
        <div className="border-b border-slate-800 px-5 py-5">
          <Link to="/platform" className="block">
            <span className="text-xs font-semibold uppercase tracking-widest text-amber-400">
              Admin Console
            </span>
            <div className="mt-1 text-lg font-semibold tracking-tight text-white">
              BizFlow Platform
            </div>
          </Link>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Platform navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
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
      </aside>

      <main className="flex-1 p-8">
        <div className="mx-auto max-w-5xl">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
