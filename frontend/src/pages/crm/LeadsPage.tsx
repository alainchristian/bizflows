import { zodResolver } from '@hookform/resolvers/zod'
import { Badge, Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { DataTable } from '../../components/DataTable.tsx'
import { MetricStrip } from '../../components/MetricStrip.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { convertLead, createLead, listLeads, type Lead } from '../../features/crm/api.ts'
import { canConvertLead, createLeadSchema, type CreateLeadValues } from '../../features/crm/schemas.ts'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const STATUS_COLOR: Record<Lead['status'], 'blue' | 'amber' | 'green' | 'gray' | 'red'> = {
  new: 'blue',
  contacted: 'amber',
  qualified: 'green',
  converted: 'gray',
  lost: 'red',
}

export function LeadsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [showForm, setShowForm] = useState(false)

  const { data: organizations } = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
  })
  const myRole = organizations?.find((org) => org.id === currentOrganizationId)?.role

  const { data: leads, isLoading } = useQuery({
    queryKey: ['crm', 'leads', currentOrganizationId],
    queryFn: listLeads,
    enabled: currentOrganizationId !== null,
  })

  const createMutation = useMutation({
    mutationFn: createLead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['crm', 'leads'] })
      reset()
      setShowForm(false)
    },
  })

  const convertMutation = useMutation({
    mutationFn: convertLead,
    onSuccess: (customer) => {
      queryClient.invalidateQueries({ queryKey: ['crm', 'leads'] })
      navigate(`/crm/customers/${customer.id}`)
    },
  })

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateLeadValues>({ resolver: zodResolver(createLeadSchema) })

  const columns: ColumnDef<Lead, unknown>[] = [
    { header: 'Name', accessorKey: 'fullName' },
    { header: 'Company', accessorKey: 'companyName', cell: (c) => c.getValue() ?? '—' },
    { header: 'Email', accessorKey: 'email', cell: (c) => c.getValue() ?? '—' },
    { header: 'Source', accessorKey: 'source', cell: (c) => c.getValue() ?? '—' },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: (c) => {
        const status = c.getValue() as Lead['status']
        return <Badge color={STATUS_COLOR[status]}>{status}</Badge>
      },
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => {
        const lead = row.original
        if (lead.status === 'converted') {
          return (
            <Button
              variant="soft"
              size="1"
              onClick={() => navigate(`/crm/customers/${lead.convertedCustomerId}`)}
            >
              View customer
            </Button>
          )
        }
        if (!canConvertLead(myRole)) return null
        return (
          <Button
            variant="soft"
            size="1"
            disabled={convertMutation.isPending || !canWrite}
            title={writeDisabledReason}
            onClick={() => convertMutation.mutate(lead.id)}
          >
            Convert
          </Button>
        )
      },
    },
  ]

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  const allLeads = leads ?? []
  const openCount = allLeads.filter((l) => l.status === 'new' || l.status === 'contacted').length
  const qualifiedCount = allLeads.filter((l) => l.status === 'qualified').length
  const convertedCount = allLeads.filter((l) => l.status === 'converted').length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="CRM · Pipeline"
        title="Leads"
        description="Track inbound inquiries and convert qualified prospects into customers."
        actions={
          <Button
            disabled={!canWrite}
            title={writeDisabledReason}
            onClick={() => setShowForm(true)}
          >
            New lead
          </Button>
        }
      />

      {leads && (
        <MetricStrip
          items={[
            { label: 'Total Leads', value: String(allLeads.length) },
            { label: 'In Progress', value: String(openCount), detail: 'New & contacted' },
            { label: 'Qualified', value: String(qualifiedCount), accent: 'pine' },
            { label: 'Converted', value: String(convertedCount), detail: 'Became customers' },
          ]}
        />
      )}

      <SlideOver
        open={showForm}
        onClose={() => setShowForm(false)}
        eyebrow="CRM · New Entry"
        title="New lead"
        description="Record an inquiry before qualifying or converting to a customer."
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={handleSubmit((values) => createMutation.mutate(values))}
        >
          {createMutation.isError && (
            <Callout.Root color="red">
              <Callout.Text>
                {createMutation.error instanceof ApiError
                  ? createMutation.error.message
                  : 'Something went wrong. Please try again.'}
              </Callout.Text>
            </Callout.Root>
          )}

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Full name
            <TextField.Root {...register('fullName')} />
            {errors.fullName && (
              <span className="text-xs font-normal text-red-600">{errors.fullName.message}</span>
            )}
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Company
            <TextField.Root {...register('companyName')} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Email
            <TextField.Root type="email" {...register('email')} />
            {errors.email && (
              <span className="text-xs font-normal text-red-600">{errors.email.message}</span>
            )}
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Phone
            <TextField.Root {...register('phone')} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Source
            <TextField.Root placeholder="e.g. referral, website" {...register('source')} />
          </label>

          <div className="mt-2 flex items-center gap-3 border-t border-[var(--bf-border)] pt-4">
            <Button
              type="submit"
              disabled={createMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              {createMutation.isPending ? 'Creating...' : 'Create lead'}
            </Button>
            <Button type="button" variant="outline" color="gray" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </SlideOver>

      <div>
        {isLoading && <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>}
        {leads && (
          <DataTable
            columns={columns}
            data={leads}
            searchPlaceholder="Search leads..."
            emptyMessage="No leads yet."
          />
        )}
      </div>
    </div>
  )
}
