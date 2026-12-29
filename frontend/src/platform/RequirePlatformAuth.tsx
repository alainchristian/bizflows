import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { usePlatformAuthStore } from './auth-store.ts'

export function RequirePlatformAuth() {
  const accessToken = usePlatformAuthStore((s) => s.accessToken)
  const location = useLocation()

  if (!accessToken) {
    return <Navigate to="/platform/login" state={{ from: location }} replace />
  }

  return <Outlet />
}
