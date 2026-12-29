import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@radix-ui/themes'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import { listPlatformAuditLogs, type PlatformAuditLogItem } from './api.ts'

const PAGE_SIZE = 20

function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString()
}

function formatActor(entry: PlatformAuditLogItem): string {
  const metaEmail = entry.metadata && typeof entry.metadata.email === 'string'
    ? entry.metadata.email
    : null
  if (metaEmail) return metaEmail
  if (entry.actorPlatformUserId) return entry.actorPlatformUserId.slice(0, 8)
  return '—'
}

export function PlatformAuditLogsPage() {
  const [page, setPage] = useState(1)

  const logsQuery = useQuery({
    queryKey: ['platform', 'audit-logs', page, PAGE_SIZE],
    queryFn: () => listPlatformAuditLogs({ page, pageSize: PAGE_SIZE }),
    retry: false,
  })

  const pagination = logsQuery.data?.pagination

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Platform Audit Logs
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Append-only record of platform authentication and administrative events.
        </p>
      </div>

      {logsQuery.isError ? (
        <QueryErrorBanner
          title="Could not load platform audit logs"
          error={logsQuery.error}
          onRetry={() => void logsQuery.refetch()}
        />
      ) : null}

      {logsQuery.isLoading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading audit logs...
        </div>
      ) : null}

      {logsQuery.data && pagination ? (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          {logsQuery.data.data.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No platform audit log entries yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {logsQuery.data.data.map((entry) => (
                    <tr key={entry.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {formatTimestamp(entry.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-medium text-slate-900">
                        {entry.action}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{formatActor(entry)}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {entry.entityType}
                        {entry.entityId ? `:${entry.entityId.slice(0, 8)}` : ''}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                        {entry.ip ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            <span>
              Page {pagination.page} of {Math.max(1, pagination.totalPages)} ({pagination.total} total)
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
