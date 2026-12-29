import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import { getPlatformMe, listPlatformOrganizations } from './api.ts'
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

  const orgsSummaryQuery = useQuery({
    queryKey: ['platform', 'organizations', 'summary'],
    queryFn: () => listPlatformOrganizations({ page: 1, pageSize: 1 }),
    retry: false,
  })

  const user = meQuery.data ?? cachedUser
  const summary = orgsSummaryQuery.data?.summary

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

      {orgsSummaryQuery.isError ? (
        <QueryErrorBanner
          title="Could not load business counts"
          error={orgsSummaryQuery.error}
          onRetry={() => void orgsSummaryQuery.refetch()}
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
              Manage registered businesses in the{' '}
              <Link to="/platform/organizations" className="font-medium text-slate-900 underline">
                Businesses
              </Link>{' '}
              directory.
            </p>
          </div>
        )}
      </div>

      {summary ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Businesses
            </div>
            <div className="mt-2 text-3xl font-semibold text-slate-900">
              {summary.totalOrganizations}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Suspended Businesses
            </div>
            <div className="mt-2 text-3xl font-semibold text-amber-700">
              {summary.suspendedOrganizations}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
