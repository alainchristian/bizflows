import { zodResolver } from '@hookform/resolvers/zod'
import { Badge, Button, Callout, Select, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ColumnDef } from '@tanstack/react-table'
import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { DataTable } from '../../components/DataTable.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import {
  createCatalogItem,
  listCatalogItems,
  updateCatalogItem,
  type CatalogItem,
} from '../../features/catalog/api.ts'
import {
  canManageCatalog,
  catalogItemFormSchema,
  fromPriceAmount,
  toPriceAmount,
  type CatalogItemFormValues,
} from '../../features/catalog/schemas.ts'
import { CURRENCY_OPTIONS } from '../../features/organizations/schemas.ts'
import { listMyOrganizations } from '../../features/organizations/api.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { listTaxRules } from '../../features/tax/api.ts'
import { fromRateBasisPoints } from '../../features/tax/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { formatMoney } from '../../lib/intl.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const NO_TAX_RULE = 'none'

const EMPTY_FORM: CatalogItemFormValues = {
  name: '',
  description: undefined,
  type: 'product',
  price: '',
  currencyCode: '',
  sku: undefined,
  taxRuleId: NO_TAX_RULE,
}

export function CatalogPage() {
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()
  const [showForm, setShowForm] = useState(false)
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null)

  const { data: organizations } = useQuery({
    queryKey: ['organizations'],
    queryFn: listMyOrganizations,
  })
  const myRole = organizations?.find((org) => org.id === currentOrganizationId)?.role
  const canManage = canManageCatalog(myRole)

  const { data: items, isLoading } = useQuery({
    queryKey: ['catalog', 'items', currentOrganizationId],
    queryFn: listCatalogItems,
    enabled: currentOrganizationId !== null,
  })

  const { data: taxRules } = useQuery({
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
  } = useForm<CatalogItemFormValues>({
    resolver: zodResolver(catalogItemFormSchema),
    defaultValues: EMPTY_FORM,
  })

  useEffect(() => {
    if (editingItem) {
      reset({
        name: editingItem.name,
        description: editingItem.description ?? undefined,
        type: editingItem.type,
        price: fromPriceAmount(editingItem.priceAmount, editingItem.currencyCode),
        currencyCode: editingItem.currencyCode,
        sku: editingItem.sku ?? undefined,
        taxRuleId: editingItem.taxRuleId ?? NO_TAX_RULE,
      })
    } else {
      reset(EMPTY_FORM)
    }
  }, [editingItem, reset])

  const saveMutation = useMutation({
    mutationFn: (values: CatalogItemFormValues) => {
      const input = {
        name: values.name,
        description: values.description,
        type: values.type,
        priceAmount: toPriceAmount(values.price, values.currencyCode),
        currencyCode: values.currencyCode,
        sku: values.sku,
        taxRuleId: values.taxRuleId === NO_TAX_RULE ? null : values.taxRuleId,
      }
      return editingItem ? updateCatalogItem(editingItem.id, input) : createCatalogItem(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['catalog', 'items'] })
      setShowForm(false)
      setEditingItem(null)
    },
  })

  const toggleActiveMutation = useMutation({
    mutationFn: (item: CatalogItem) => updateCatalogItem(item.id, { isActive: !item.isActive }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['catalog', 'items'] }),
  })

  const openCreateForm = () => {
    setEditingItem(null)
    setShowForm(true)
  }

  const openEditForm = (item: CatalogItem) => {
    setEditingItem(item)
    setShowForm(true)
  }

  const taxRuleNameById = new Map((taxRules ?? []).map((rule) => [rule.id, rule.name]))

  const columns: ColumnDef<CatalogItem, unknown>[] = [
    { header: 'Name', accessorKey: 'name' },
    {
      header: 'Type',
      accessorKey: 'type',
      cell: (c) => (
        <Badge color={c.getValue() === 'product' ? 'blue' : 'jade'}>{c.getValue() as string}</Badge>
      ),
    },
    {
      header: 'Price',
      accessorFn: (item) => formatMoney(item.priceAmount, item.currencyCode),
      cell: (c) => <span className="font-numeric">{c.getValue() as string}</span>,
    },
    {
      header: 'SKU',
      accessorKey: 'sku',
      cell: (c) => <span className="font-numeric">{(c.getValue() as string | null) ?? '—'}</span>,
    },
    {
      header: 'Status',
      accessorKey: 'isActive',
      cell: (c) => (
        <Badge color={c.getValue() ? 'green' : 'gray'}>{c.getValue() ? 'active' : 'inactive'}</Badge>
      ),
    },
    ...(canManage
      ? [
          {
            header: 'Tax rule',
            accessorFn: (item: CatalogItem) =>
              item.taxRuleId ? (taxRuleNameById.get(item.taxRuleId) ?? 'Unknown') : '—',
          } satisfies ColumnDef<CatalogItem, unknown>,
        ]
      : []),
    ...(canManage
      ? [
          {
            id: 'actions',
            header: '',
            cell: ({ row }: { row: { original: CatalogItem } }) => {
              const item = row.original
              return (
                <div className="flex gap-2">
                  <Button
                    variant="soft"
                    size="1"
                    disabled={!canWrite}
                    title={writeDisabledReason}
                    onClick={() => openEditForm(item)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="soft"
                    color={item.isActive ? 'red' : 'green'}
                    size="1"
                    disabled={toggleActiveMutation.isPending || !canWrite}
                    title={writeDisabledReason}
                    onClick={() => toggleActiveMutation.mutate(item)}
                  >
                    {item.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                </div>
              )
            },
          } satisfies ColumnDef<CatalogItem, unknown>,
        ]
      : []),
  ]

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
        eyebrow="Sales & Billing"
        title="Catalog"
        description="Standardized services and products with default pricing and tax rules."
        actions={
          canManage ? (
            <Button disabled={!canWrite} title={writeDisabledReason} onClick={openCreateForm}>
              New item
            </Button>
          ) : undefined
        }
      />

      {canManage && (
        <SlideOver
          open={showForm}
          onClose={() => setShowForm(false)}
          eyebrow={editingItem ? 'Catalog · Edit' : 'Catalog · New'}
          title={editingItem ? 'Edit item' : 'New catalog item'}
          description="Prices are stored in integer minor units and snapshotted onto quotations and invoices."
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
              <TextField.Root {...register('name')} />
              {errors.name && (
                <span className="text-xs font-normal text-red-600">{errors.name.message}</span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Description
              <TextField.Root {...register('description')} />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Type
              <Controller
                control={control}
                name="type"
                render={({ field }) => (
                  <Select.Root value={field.value} onValueChange={field.onChange}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value="product">Product</Select.Item>
                      <Select.Item value="service">Service</Select.Item>
                    </Select.Content>
                  </Select.Root>
                )}
              />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Price
              <TextField.Root inputMode="decimal" placeholder="0.00" {...register('price')} />
              {errors.price && (
                <span className="text-xs font-normal text-red-600">{errors.price.message}</span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Currency
              <Controller
                control={control}
                name="currencyCode"
                render={({ field }) => (
                  <Select.Root value={field.value} onValueChange={field.onChange}>
                    <Select.Trigger placeholder="Select a currency" />
                    <Select.Content>
                      {CURRENCY_OPTIONS.map((option) => (
                        <Select.Item key={option.code} value={option.code}>
                          {option.label}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                )}
              />
              {errors.currencyCode && (
                <span className="text-xs font-normal text-red-600">
                  {errors.currencyCode.message}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              SKU
              <TextField.Root placeholder="Optional, mainly for products" {...register('sku')} />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Tax rule
              <Controller
                control={control}
                name="taxRuleId"
                render={({ field }) => (
                  <Select.Root value={field.value} onValueChange={field.onChange}>
                    <Select.Trigger />
                    <Select.Content>
                      <Select.Item value={NO_TAX_RULE}>No tax rule</Select.Item>
                      {(taxRules ?? [])
                        .filter((rule) => rule.isActive)
                        .map((rule) => (
                          <Select.Item key={rule.id} value={rule.id}>
                            {rule.name} ({fromRateBasisPoints(rule.rateBasisPoints)}%)
                          </Select.Item>
                        ))}
                    </Select.Content>
                  </Select.Root>
                )}
              />
            </label>

            <div className="mt-2 flex items-center gap-3 border-t border-[var(--bf-border)] pt-4">
              <Button
                type="submit"
                disabled={saveMutation.isPending || !canWrite}
                title={writeDisabledReason}
              >
                {saveMutation.isPending
                  ? 'Saving...'
                  : editingItem
                    ? 'Save changes'
                    : 'Create item'}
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
      )}

      <div>
        {isLoading && <p className="text-sm text-[var(--bf-text-muted)]">Loading...</p>}
        {items && (
          <DataTable
            columns={columns}
            data={items}
            searchPlaceholder="Search catalog..."
            emptyMessage="No catalog items yet."
          />
        )}
      </div>
    </div>
  )
}
