import { useQuery } from '@tanstack/react-query'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import { getPlatformMe } from './api.ts'
import { usePlatformAuthStore } from './auth-store.ts'

export function PlatformOverviewPage() {
  const cachedUser = usePlatformAuthStore((s) => s.user)
  const setUser = usePlatformAuthStore((s) => s.setUser)

  const meQuery = useQuery({
    queryKey: ['platform', 'me'],
    queryFn: async () => {
      const profile = await getPlatformMe()
      setUser(profile)
      return profile
    },
    retry: false,
  })

  const user = meQuery.data ?? cachedUser

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Platform Overview
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          BizFlow Platform administration shell.
        </p>
      </div>

      {meQuery.isError ? (
        <QueryErrorBanner
          title="Could not load platform profile"
          error={meQuery.error}
          onRetry={() => void meQuery.refetch()}
        />
      ) : null}

      <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        {meQuery.isLoading && !user ? (
          <p className="text-sm text-slate-500">Loading platform profile...</p>
        ) : (
          <div className="space-y-3">
            <p className="text-base font-medium text-slate-900">
              Signed in as {user?.fullName ?? 'Platform Administrator'}
              {user?.email ? ` (${user.email})` : ''}.
            </p>
            <p className="text-sm text-slate-600">
              Tenant management and platform operational tools will be added in upcoming steps.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
