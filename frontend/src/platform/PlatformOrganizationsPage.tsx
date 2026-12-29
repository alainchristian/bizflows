import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, TextField } from '@radix-ui/themes'
import { Link } from 'react-router-dom'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import {
  listPlatformOrganizations,
  type OrganizationStatusValue,
} from './api.ts'

const PAGE_SIZE = 20

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString()
}

export function PlatformOrganizationsPage() {
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | OrganizationStatusValue>('all')

  const trimmedSearch = searchInput.trim()

  const orgsQuery = useQuery({
    queryKey: ['platform', 'organizations', page, PAGE_SIZE, trimmedSearch, statusFilter],
    queryFn: () =>
      listPlatformOrganizations({
        page,
        pageSize: PAGE_SIZE,
        search: trimmedSearch || undefined,
        status: statusFilter === 'all' ? undefined : statusFilter,
      }),
    retry: false,
  })

  const pagination = orgsQuery.data?.pagination

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Businesses</h1>
        <p className="mt-1 text-sm text-slate-600">
          Directory of tenant organizations and their operational status.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-xs">
          <TextField.Root
            aria-label="Search businesses by name"
            placeholder="Search by business name..."
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value)
              setPage(1)
            }}
          />
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="platform-org-status-filter" className="text-sm text-slate-600">
            Status:
          </label>
          <select
            id="platform-org-status-filter"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | OrganizationStatusValue)
              setPage(1)
            }}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>

      {orgsQuery.isError ? (
        <QueryErrorBanner
          title="Could not load businesses"
          error={orgsQuery.error}
          onRetry={() => void orgsQuery.refetch()}
        />
      ) : null}

      {orgsQuery.isLoading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading businesses...
        </div>
      ) : null}

      {orgsQuery.data && pagination ? (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          {orgsQuery.data.data.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No businesses match the current filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Business</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Plan / Billing</th>
                    <th className="px-4 py-3">Country / Currency</th>
                    <th className="px-4 py-3">Members</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {orgsQuery.data.data.map((org) => (
                    <tr key={org.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <Link
                          to={`/platform/organizations/${org.id}`}
                          className="text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                        >
                          {org.name}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            org.status === 'suspended'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {org.status === 'suspended' ? 'Suspended' : 'Active'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                        <div className="capitalize">
                          <span className="font-medium text-slate-900">{org.planCode}</span>{' '}
                          <span className="text-xs text-slate-500">({org.subscriptionState})</span>
                        </div>
                        {org.paidUntil ? (
                          <div className="text-xs text-slate-500">
                            Paid until {formatDate(org.paidUntil)}
                          </div>
                        ) : org.trialEndsAt ? (
                          <div className="text-xs text-slate-500">
                            Trial ends {formatDate(org.trialEndsAt)}
                          </div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {org.countryCode} · {org.baseCurrency}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                        {org.memberCount}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {org.ownerName ? (
                          <div>
                            <div className="font-medium text-slate-900">{org.ownerName}</div>
                            <div className="text-xs text-slate-500">{org.ownerEmail}</div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {formatDate(org.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            <span>
              Page {pagination.page} of {Math.max(1, pagination.totalPages)} ({pagination.total}{' '}
              total)
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="1"
                variant="soft"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="1"
                variant="soft"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
