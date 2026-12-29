import { useQuery } from '@tanstack/react-query'
import { useOrganizationStore } from '../../stores/organization-store.ts'
import { listMyOrganizations, type OrganizationSummary } from './api.ts'

export function useCurrentOrganizationRole(): {
  role: OrganizationSummary['role'] | null
  organization: OrganizationSummary | null
  canViewReports: boolean
  isLoading: boolean
  isError: boolean
  error: unknown
  refetch: () => Promise<unknown>
} {
  const currentOrganizationId = useOrganizationStore((s) => s.currentOrganizationId)
  const query = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
    enabled: currentOrganizationId !== null,
  })

  const organization =
    query.data?.find((org) => org.id === currentOrganizationId) ?? null
  const role = organization?.role ?? null

  return {
    role,
    organization,
    canViewReports: !query.isError && (role === 'owner' || role === 'admin'),
    isLoading: currentOrganizationId !== null && query.isLoading,
    isError: currentOrganizationId !== null && query.isError,
    error: query.error,
    refetch: () => query.refetch(),
  }
}
