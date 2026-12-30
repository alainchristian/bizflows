import { useQuery } from '@tanstack/react-query'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { getCurrentOrganization } from './api.ts'

export const SUSPENDED_WRITE_DISABLED_REASON =
  'This business is suspended. Changes are disabled until it is reactivated.'

/**
 * Single shared source of truth for whether mutating controls on tenant screens
 * are enabled. Shares the same React Query key as AppLayout so no extra request
 * is made, while still working when a form or detail page is opened directly by URL.
 */
export function useOrganizationWriteAccess() {
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const query = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: Boolean(currentOrganizationId),
    retry: false,
  })
  const isSuspended = query.data?.status === 'suspended'
  return {
    isSuspended,
    canWrite: !isSuspended,
    writeDisabledReason: isSuspended ? SUSPENDED_WRITE_DISABLED_REASON : undefined,
  }
}
