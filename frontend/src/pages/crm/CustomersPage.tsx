import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { DataTable } from '../../components/DataTable.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { QueryErrorBanner } from '../../components/QueryErrorBanner.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { createCustomer, listCustomers, type Customer } from '../../features/crm/api.ts'
import { customerFormSchema, type CustomerFormValues } from '../../features/crm/schemas.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const columns: ColumnDef<Customer, unknown>[] = [
  { header: 'Name', accessorKey: 'name' },
  { header: 'Email', accessorKey: 'email', cell: (c) => c.getValue() ?? '—' },
  { header: 'Phone', accessorKey: 'phone', cell: (c) => c.getValue() ?? '—' },
]

export function CustomersPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [showCreate, setShowCreate] = useState(false)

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

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: { name: '', email: '', phone: '' },
  })

  const createMutation = useMutation({
    mutationFn: (values: CustomerFormValues) =>
      createCustomer({
        name: values.name,
        email: values.email ?? null,
        phone: values.phone ?? null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['crm', 'customers', currentOrganizationId] })
      reset({ name: '', email: '', phone: '' })
      setShowCreate(false)
    },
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
        description="Active client accounts for quotations, invoices, and payments."
        actions={
          <Button
            disabled={!canWrite}
            title={writeDisabledReason}
            onClick={() => {
              reset({ name: '', email: '', phone: '' })
              createMutation.reset()
              setShowCreate(true)
            }}
          >
            New customer
          </Button>
        }
      />

      <SlideOver
        open={showCreate}
        onClose={() => setShowCreate(false)}
        eyebrow="CRM · New"
        title="New customer"
        description="Add a client account directly without converting a lead."
      >
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={handleSubmit((values) => {
            if (!canWrite) return
            createMutation.mutate(values)
          })}
        >
          {createMutation.isError && (
            <Callout.Root color="red" role="alert">
              <Callout.Text>
                {createMutation.error instanceof ApiError
                  ? createMutation.error.message
                  : 'Something went wrong. Please try again.'}
              </Callout.Text>
            </Callout.Root>
          )}

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Name
            <TextField.Root placeholder="Acme Corporation" {...register('name')} />
            {errors.name && (
              <span className="text-xs font-normal text-red-600">{errors.name.message}</span>
            )}
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Email
            <TextField.Root
              type="email"
              placeholder="billing@acme.example"
              {...register('email')}
            />
            {errors.email && (
              <span className="text-xs font-normal text-red-600">{errors.email.message}</span>
            )}
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Phone
            <TextField.Root placeholder="+1 555 0100" {...register('phone')} />
            {errors.phone && (
              <span className="text-xs font-normal text-red-600">{errors.phone.message}</span>
            )}
          </label>

          <div className="mt-2 flex items-center gap-3 border-t border-[var(--bf-border)] pt-4">
            <Button
              type="submit"
              disabled={createMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              {createMutation.isPending ? 'Creating...' : 'Create customer'}
            </Button>
            <Button
              type="button"
              variant="outline"
              color="gray"
              onClick={() => setShowCreate(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </SlideOver>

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
