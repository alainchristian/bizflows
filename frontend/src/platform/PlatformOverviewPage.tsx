import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import { getPlatformMe, getPlatformOverview } from './api.ts'
import { usePlatformAuthStore } from './auth-store.ts'

function formatOverviewMoney(minorUnits: number, currency: string): string {
  const major = minorUnits / 100
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
    }).format(major)
  } catch {
    return `${major.toFixed(2)} ${currency}`
  }
}

function formatUtcTimestamp(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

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

  const overviewQuery = useQuery({
    queryKey: ['platform', 'overview'],
    queryFn: getPlatformOverview,
    retry: false,
  })

  const user = meQuery.data ?? cachedUser
  const overview = overviewQuery.data

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Platform Overview
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Platform-level business counts, subscription revenue (UTC), and upcoming renewals.
        </p>
      </div>

      {meQuery.isError ? (
        <QueryErrorBanner
          title="Could not load platform profile"
          error={meQuery.error}
          onRetry={() => void meQuery.refetch()}
        />
      ) : null}

      {overviewQuery.isError ? (
        <QueryErrorBanner
          title="Could not load platform overview"
          error={overviewQuery.error}
          onRetry={() => void overviewQuery.refetch()}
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

      {overviewQuery.isLoading && !overview ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading platform figures...
        </div>
      ) : null}

      {overview ? (
        <>
          {/* Top counts */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Total Businesses
              </div>
              <div className="mt-2 text-3xl font-semibold text-slate-900">
                {overview.businesses.total}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Suspended Businesses
              </div>
              <div className="mt-2 text-3xl font-semibold text-amber-700">
                {overview.businesses.suspended}
              </div>
            </div>
          </div>

          {/* By subscription state & by plan */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">
                Businesses by subscription state
              </h2>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                {(
                  [
                    ['trialing', 'Trialing'],
                    ['active', 'Active'],
                    ['free', 'Free'],
                    ['expired', 'Expired'],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="rounded-md border border-slate-100 bg-slate-50 px-3.5 py-2.5"
                  >
                    <dt className="text-xs font-medium text-slate-500">{label}</dt>
                    <dd className="mt-1 text-xl font-semibold text-slate-900">
                      {overview.businesses.bySubscriptionState[key]}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Businesses by plan</h2>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                {(
                  [
                    ['free', 'Free'],
                    ['starter', 'Starter'],
                    ['business', 'Business'],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="rounded-md border border-slate-100 bg-slate-50 px-3.5 py-2.5"
                  >
                    <dt className="text-xs font-medium text-slate-500">{label}</dt>
                    <dd className="mt-1 text-xl font-semibold text-slate-900">
                      {overview.businesses.byPlan[key]}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          {/* Subscription money received (last 12 calendar months, UTC, per currency) */}
          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Subscription payments received (last 12 months, UTC)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Grouped by currency (currencies are never added together). Cancelled payments are
                excluded.
              </p>
            </div>
            {overview.revenueLast12MonthsUtc.currencies.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No subscription payments recorded in the last 12 months.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Month (UTC)</th>
                      {overview.revenueLast12MonthsUtc.currencies.map((currency) => (
                        <th key={currency} className="px-4 py-3 text-right">
                          {currency}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {overview.revenueLast12MonthsUtc.months.map((row) => (
                      <tr key={row.month}>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-700">
                          {row.month}
                        </td>
                        {overview.revenueLast12MonthsUtc.currencies.map((currency) => {
                          const cell = row.totalsByCurrency[currency]
                          return (
                            <td
                              key={currency}
                              className="whitespace-nowrap px-4 py-2.5 text-right text-slate-900"
                            >
                              {cell && cell.amount > 0
                                ? formatOverviewMoney(cell.amount, currency)
                                : '—'}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Expiring in next 14 days */}
          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Ending in the next 14 days ({overview.expiringNext14Days.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Businesses whose trial or paid period ends within 14 days, soonest first.
              </p>
            </div>
            {overview.expiringNext14Days.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No trials or paid periods ending in the next 14 days.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Business</th>
                      <th className="px-4 py-3">Plan</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Ends (UTC)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {overview.expiringNext14Days.map((item) => (
                      <tr key={item.organizationId}>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          <Link
                            to={`/platform/organizations/${item.organizationId}`}
                            className="text-slate-900 underline hover:text-slate-700"
                          >
                            {item.organizationName}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 capitalize text-slate-700">{item.planCode}</td>
                        <td className="px-4 py-2.5 capitalize text-slate-700">
                          {item.endingKind}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-600">
                          {formatUtcTimestamp(item.endsAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  )
}
