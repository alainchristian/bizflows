import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Callout } from '@radix-ui/themes'
import { Link, useParams } from 'react-router-dom'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import {
  getPlatformOrganization,
  PlatformApiError,
  reactivatePlatformOrganization,
  suspendPlatformOrganization,
} from './api.ts'

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString()
}

export function PlatformOrganizationDetailPage() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()

  const [suspendDialogOpen, setSuspendDialogOpen] = useState(false)
  const [suspendReason, setSuspendReason] = useState('')
  const [suspendValidationError, setSuspendValidationError] = useState<string | null>(null)
  const [reactivateDialogOpen, setReactivateDialogOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const orgQuery = useQuery({
    queryKey: ['platform', 'organizations', id],
    queryFn: () => getPlatformOrganization(id!),
    enabled: Boolean(id),
    retry: false,
  })

  const suspendMutation = useMutation({
    mutationFn: (reason: string) => suspendPlatformOrganization(id!, reason),
    onSuccess: (updated) => {
      queryClient.setQueryData(['platform', 'organizations', id], updated)
      void queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations'],
        predicate: (query) => query.queryKey[2] !== id,
      })
      setSuspendDialogOpen(false)
      setSuspendReason('')
      setSuspendValidationError(null)
      setActionError(null)
    },
    onError: (err) => {
      setActionError(
        err instanceof PlatformApiError ? err.message : 'Failed to suspend business.',
      )
    },
  })

  const reactivateMutation = useMutation({
    mutationFn: () => reactivatePlatformOrganization(id!),
    onSuccess: (updated) => {
      queryClient.setQueryData(['platform', 'organizations', id], updated)
      void queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations'],
        predicate: (query) => query.queryKey[2] !== id,
      })
      setReactivateDialogOpen(false)
      setActionError(null)
    },
    onError: (err) => {
      setActionError(
        err instanceof PlatformApiError ? err.message : 'Failed to reactivate business.',
      )
    },
  })

  const handleSuspendSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const trimmed = suspendReason.trim()
    if (trimmed.length < 3 || trimmed.length > 500) {
      setSuspendValidationError('Reason must be between 3 and 500 characters.')
      return
    }
    setSuspendValidationError(null)
    setActionError(null)
    suspendMutation.mutate(trimmed)
  }

  const org = orgQuery.data

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/platform/organizations"
          className="text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          ← Back to Businesses
        </Link>
      </div>

      {orgQuery.isError ? (
        <QueryErrorBanner
          title="Could not load business details"
          error={orgQuery.error}
          onRetry={() => void orgQuery.refetch()}
        />
      ) : null}

      {orgQuery.isLoading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading business details...
        </div>
      ) : null}

      {org ? (
        <>
          <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                  {org.name}
                </h1>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    org.status === 'suspended'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {org.status === 'suspended' ? 'Suspended' : 'Active'}
                </span>
              </div>
              <p className="text-sm text-slate-600">
                {org.countryCode} · {org.baseCurrency} · {org.timezone}
                {org.industry ? ` · ${org.industry}` : ''}
              </p>
              <p className="text-xs text-slate-500">Created {formatDateTime(org.createdAt)}</p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {org.status === 'active' ? (
                <Button
                  color="red"
                  variant="solid"
                  onClick={() => {
                    setActionError(null)
                    setSuspendValidationError(null)
                    setSuspendDialogOpen(true)
                  }}
                >
                  Suspend business
                </Button>
              ) : (
                <Button
                  color="green"
                  variant="solid"
                  onClick={() => {
                    setActionError(null)
                    setReactivateDialogOpen(true)
                  }}
                >
                  Reactivate business
                </Button>
              )}
            </div>
          </div>

          {actionError ? (
            <Callout.Root color="red" role="alert">
              <Callout.Text>{actionError}</Callout.Text>
            </Callout.Root>
          ) : null}

          {org.status === 'suspended' ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
              <div className="font-semibold">Suspended</div>
              <p className="mt-1">{org.suspendedReason ?? 'No reason recorded.'}</p>
              <p className="mt-2 text-xs text-amber-800">
                Suspended at: {formatDateTime(org.suspendedAt)}
              </p>
            </div>
          ) : null}

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Members ({org.members.length})
              </h2>
            </div>
            {org.members.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">No members found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {org.members.map((member) => (
                      <tr key={member.userId}>
                        <td className="px-4 py-3 font-medium text-slate-900">{member.fullName}</td>
                        <td className="px-4 py-3 text-slate-600">{member.email}</td>
                        <td className="px-4 py-3 capitalize text-slate-700">{member.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {suspendDialogOpen ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="suspend-dialog-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            >
              <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
                <h2 id="suspend-dialog-title" className="text-lg font-semibold text-slate-900">
                  Suspend {org.name}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  The business will be able to view and download records, but cannot make changes
                  until reactivated.
                </p>

                <form onSubmit={handleSuspendSubmit} className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="suspend-reason"
                      className="mb-1 block text-sm font-medium text-slate-800"
                    >
                      Reason (required, 3–500 characters)
                    </label>
                    <textarea
                      id="suspend-reason"
                      rows={3}
                      value={suspendReason}
                      onChange={(e) => {
                        setSuspendReason(e.target.value)
                        if (suspendValidationError) setSuspendValidationError(null)
                      }}
                      placeholder="Explain why this business is being suspended..."
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                    {suspendValidationError ? (
                      <p role="alert" className="mt-1 text-xs text-red-600">
                        {suspendValidationError}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="soft"
                      color="gray"
                      onClick={() => setSuspendDialogOpen(false)}
                      disabled={suspendMutation.isPending}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" color="red" disabled={suspendMutation.isPending}>
                      {suspendMutation.isPending ? 'Suspending...' : 'Confirm suspension'}
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          ) : null}

          {reactivateDialogOpen ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="reactivate-dialog-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            >
              <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
                <h2 id="reactivate-dialog-title" className="text-lg font-semibold text-slate-900">
                  Reactivate {org.name}?
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  This will restore full write access for {org.name} and resume scheduled overdue
                  invoice checks on the next run.
                </p>

                <div className="mt-5 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="soft"
                    color="gray"
                    onClick={() => setReactivateDialogOpen(false)}
                    disabled={reactivateMutation.isPending}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    color="green"
                    disabled={reactivateMutation.isPending}
                    onClick={() => reactivateMutation.mutate()}
                  >
                    {reactivateMutation.isPending ? 'Reactivating...' : 'Confirm reactivation'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
