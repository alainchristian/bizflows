import { Select } from '@radix-ui/themes'
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { listMyOrganizations } from '../features/organizations/api.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

export function OrgSwitcher() {
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const setCurrentOrganizationId = useOrganizationStore(
    (state) => state.setCurrentOrganizationId,
  )

  const { data: organizations, isFetching } = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
  })

  useEffect(() => {
    if (isFetching || !organizations || organizations.length === 0) return
    const stillValid = organizations.some((org) => org.id === currentOrganizationId)
    if (!stillValid) {
      setCurrentOrganizationId(organizations[0].id)
    }
  }, [organizations, isFetching, currentOrganizationId, setCurrentOrganizationId])

  if (!organizations) return null

  if (organizations.length === 0) {
    return (
      <Link
        to="/organizations/new"
        className="inline-flex items-center text-xs font-medium text-[var(--bf-brand)] hover:underline"
      >
        Create an organization
      </Link>
    )
  }

  const activeValue = currentOrganizationId ?? organizations[0]?.id ?? ''

  return (
    <Select.Root value={activeValue} onValueChange={setCurrentOrganizationId}>
      <Select.Trigger className="w-full" />
      <Select.Content>
        {organizations.map((org) => (
          <Select.Item key={org.id} value={org.id}>
            {org.name}
          </Select.Item>
        ))}
      </Select.Content>
    </Select.Root>
  )
}
