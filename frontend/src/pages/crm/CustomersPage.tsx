import { useQuery } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useNavigate } from 'react-router-dom'
import { DataTable } from '../../components/DataTable.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { QueryErrorBanner } from '../../components/QueryErrorBanner.tsx'
import { listCustomers, type Customer } from '../../features/crm/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const columns: ColumnDef<Customer, unknown>[] = [
  { header: 'Name', accessorKey: 'name' },
  { header: 'Email', accessorKey: 'email', cell: (c) => c.getValue() ?? '—' },
  { header: 'Phone', accessorKey: 'phone', cell: (c) => c.getValue() ?? '—' },
]

export function CustomersPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)

  const {
    data: customers,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="CRM"
        title="Customers"
        description="Active client accounts converted from qualified leads."
      />

      <div>
        {isLoading && <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>}
        {isError && (
          <QueryErrorBanner
            title="Could not load customers"
            error={error}
            onRetry={() => {
              void refetch()
            }}
          />
        )}
        {customers && !isError && (
          <DataTable
            columns={columns}
            data={customers}
            searchPlaceholder="Search customers..."
            emptyMessage="No customers yet."
            onRowClick={(customer) => navigate(`/crm/customers/${customer.id}`)}
          />
        )}
      </div>
    </div>
  )
}
