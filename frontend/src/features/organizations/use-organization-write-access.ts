import { useQuery } from '@tanstack/react-query'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { getCanCreateOrganization, getCurrentOrganization } from './api.ts'

export const SUSPENDED_WRITE_DISABLED_REASON =
  'This business is suspended. Changes are disabled until it is reactivated.'

export const OWNER_SUSPENDED_CREATE_ORG_REASON =
  'You cannot create a new business while you own a suspended business.'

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

/**
 * Checks whether the signed-in user is allowed to create a new business.
 * Owners of a suspended business cannot create another; members/admins who
 * own no suspended business remain allowed.
 */
export function useCanCreateOrganization() {
  const query = useQuery({
    queryKey: ['organizations', 'can-create'],
    queryFn: getCanCreateOrganization,
    retry: false,
  })
  const canCreate = query.data?.canCreate !== false
  return {
    canCreate,
    disabledReason: canCreate
      ? undefined
      : (query.data?.reason ?? OWNER_SUSPENDED_CREATE_ORG_REASON),
  }
}
