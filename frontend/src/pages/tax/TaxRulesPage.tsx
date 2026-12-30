import { zodResolver } from '@hookform/resolvers/zod'
import { Badge, Button, Callout, Checkbox, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { DataTable } from '../../components/DataTable.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { createTaxRule, listTaxRules, updateTaxRule, type TaxRule } from '../../features/tax/api.ts'
import {
  canManageTaxRules,
  fromRateBasisPoints,
  taxRuleFormSchema,
  toRateBasisPoints,
  type TaxRuleFormValues,
} from '../../features/tax/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const EMPTY_FORM: TaxRuleFormValues = { name: '', rate: '', isInclusive: false }

export function TaxRulesPage() {
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [showForm, setShowForm] = useState(false)
  const [editingRule, setEditingRule] = useState<TaxRule | null>(null)

  const { data: organizations } = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
  })
  const myRole = organizations?.find((org) => org.id === currentOrganizationId)?.role
  const canManage = canManageTaxRules(myRole)

  const { data: rules, isLoading } = useQuery({
    queryKey: ['tax', 'rules', currentOrganizationId],
    queryFn: listTaxRules,
    enabled: currentOrganizationId !== null && canManage,
  })

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TaxRuleFormValues>({
    resolver: zodResolver(taxRuleFormSchema),
    defaultValues: EMPTY_FORM,
  })

  useEffect(() => {
    if (editingRule) {
      reset({
        name: editingRule.name,
        rate: fromRateBasisPoints(editingRule.rateBasisPoints),
        isInclusive: editingRule.isInclusive,
      })
    } else {
      reset(EMPTY_FORM)
    }
  }, [editingRule, reset])

  const saveMutation = useMutation({
    mutationFn: (values: TaxRuleFormValues) => {
      const input = {
        name: values.name,
        rateBasisPoints: toRateBasisPoints(values.rate),
        isInclusive: values.isInclusive,
      }
      return editingRule ? updateTaxRule(editingRule.id, input) : createTaxRule(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tax', 'rules'] })
      setShowForm(false)
      setEditingRule(null)
    },
  })

  const toggleActiveMutation = useMutation({
    mutationFn: (rule: TaxRule) => updateTaxRule(rule.id, { isActive: !rule.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tax', 'rules'] }),
  })

  const openCreateForm = () => {
    setEditingRule(null)
    setShowForm(true)
  }

  const openEditForm = (rule: TaxRule) => {
    setEditingRule(rule)
    setShowForm(true)
  }

  const columns: ColumnDef<TaxRule, unknown>[] = [
    { header: 'Name', accessorKey: 'name' },
    {
      header: 'Rate',
      accessorFn: (rule) => `${fromRateBasisPoints(rule.rateBasisPoints)}%`,
      cell: (c) => <span className="font-numeric">{c.getValue() as string}</span>,
    },
    {
      header: 'Pricing',
      accessorKey: 'isInclusive',
      cell: (c) => (c.getValue() ? 'Inclusive' : 'Exclusive'),
    },
    {
      header: 'Status',
      accessorKey: 'isActive',
      cell: (c) => (
        <Badge color={c.getValue() ? 'green' : 'gray'}>{c.getValue() ? 'active' : 'inactive'}</Badge>
      ),
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => {
        const rule = row.original
        return (
          <div className="flex gap-2">
            <Button
              variant="soft"
              size="1"
              disabled={!canWrite}
              title={writeDisabledReason}
              onClick={() => openEditForm(rule)}
            >
              Edit
            </Button>
            <Button
              variant="soft"
              color={rule.isActive ? 'red' : 'green'}
              size="1"
              disabled={toggleActiveMutation.isPending || !canWrite}
              title={writeDisabledReason}
              onClick={() => toggleActiveMutation.mutate(rule)}
            >
              {rule.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </div>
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

  if (!canManage) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        You don't have access to tax settings.
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace · Tax Engine"
        title="Tax settings"
        description="Configure inclusive or exclusive tax rules calculated in integer basis points."
        actions={
          <Button disabled={!canWrite} title={writeDisabledReason} onClick={openCreateForm}>
            New tax rule
          </Button>
        }
      />

      <SlideOver
        open={showForm}
        onClose={() => setShowForm(false)}
        eyebrow={editingRule ? 'Tax Rule · Edit' : 'Tax Rule · New'}
        title={editingRule ? 'Edit tax rule' : 'New tax rule'}
        description="Changes apply only to new quotations and invoices; past documents stay snapshotted."
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
        >
          {saveMutation.isError && (
            <Callout.Root color="red">
              <Callout.Text>
                {saveMutation.error instanceof ApiError
                  ? saveMutation.error.message
                  : 'Something went wrong. Please try again.'}
              </Callout.Text>
            </Callout.Root>
          )}

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Name
            <TextField.Root placeholder="e.g. VAT, Sales Tax" {...register('name')} />
            {errors.name && (
              <span className="text-xs font-normal text-red-600">{errors.name.message}</span>
            )}
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
            Rate (%)
            <TextField.Root inputMode="decimal" placeholder="0.00" {...register('rate')} />
            {errors.rate && (
              <span className="text-xs font-normal text-red-600">{errors.rate.message}</span>
            )}
          </label>

          <label className="flex items-center gap-2.5 text-sm text-[var(--bf-text-secondary)]">
            <Controller
              control={control}
              name="isInclusive"
              render={({ field }) => (
                <Checkbox
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
              )}
            />
            Prices already include this tax
          </label>

          <div className="mt-2 flex items-center gap-3 border-t border-[var(--bf-border)] pt-4">
            <Button
              type="submit"
              disabled={saveMutation.isPending || !canWrite}
              title={writeDisabledReason}
            >
              {saveMutation.isPending
                ? 'Saving...'
                : editingRule
                  ? 'Save changes'
                  : 'Create tax rule'}
            </Button>
            <Button
              type="button"
              variant="outline"
              color="gray"
              onClick={() => setShowForm(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </SlideOver>

      <div>
        {isLoading && <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>}
        {rules && (
          <DataTable
            columns={columns}
            data={rules}
            searchPlaceholder="Search tax rules..."
            emptyMessage="No tax rules yet."
          />
        )}
      </div>
    </div>
  )
}
