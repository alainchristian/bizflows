import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, TextArea, TextField } from '@radix-ui/themes'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Controller, FormProvider, useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { LineItemTable } from '../../components/LineItemTable.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SuspendedReadOnlyNotice } from '../../components/SuspendedReadOnlyNotice.tsx'
import { listCatalogItems } from '../../features/catalog/api.ts'
import { listCustomers } from '../../features/crm/api.ts'
import { CURRENCY_OPTIONS } from '../../features/organizations/schemas.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import { createQuotation, getQuotation, updateQuotation } from '../../features/quotations/api.ts'
import { quotationFormSchema, type QuotationFormValues } from '../../features/quotations/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

export function QuotationBuilderPage() {
  const { id } = useParams<{ id: string }>()
  const isEditing = Boolean(id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)
  const { canWrite, writeDisabledReason } = useOrganizationWriteAccess()

  const { data: existingQuotation } = useQuery({
    queryKey: ['quotations', id],
    queryFn: () => getQuotation(id!),
    enabled: isEditing && currentOrganizationId !== null,
  })
  const { data: customers } = useQuery({
    queryKey: ['crm', 'customers', currentOrganizationId],
    queryFn: listCustomers,
    enabled: currentOrganizationId !== null,
  })
  const { data: catalogItems } = useQuery({
    queryKey: ['catalog', 'items', currentOrganizationId],
    queryFn: listCatalogItems,
    enabled: currentOrganizationId !== null,
  })

  const form = useForm<QuotationFormValues>({
    resolver: zodResolver(quotationFormSchema),
    defaultValues: {
      customerId: '',
      currencyCode: '',
      validUntil: undefined,
      notes: undefined,
      items: [{ catalogItemId: '', quantity: '1' }],
    },
  })
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
    watch,
  } = form
  const currencyCode = watch('currencyCode')

  useEffect(() => {
    if (!existingQuotation) return
    reset({
      customerId: existingQuotation.customerId,
      currencyCode: existingQuotation.currencyCode,
      validUntil: existingQuotation.validUntil ?? undefined,
      notes: existingQuotation.notes ?? undefined,
      items:
        existingQuotation.items.length > 0
          ? existingQuotation.items.map((item) => ({
              catalogItemId: item.catalogItemId,
              quantity: String(item.quantity),
            }))
          : [{ catalogItemId: '', quantity: '1' }],
    })
  }, [existingQuotation, reset])

  const mutation = useMutation({
    mutationFn: (values: QuotationFormValues) => {
      const payload = {
        customerId: values.customerId,
        currencyCode: values.currencyCode,
        validUntil: values.validUntil,
        notes: values.notes,
        items: values.items.map((item) => ({
          catalogItemId: item.catalogItemId,
          quantity: Number(item.quantity),
        })),
      }
      return isEditing ? updateQuotation(id!, payload) : createQuotation(payload)
    },
    onSuccess: (quotation) => {
      queryClient.invalidateQueries({ queryKey: ['quotations'] })
      navigate(`/quotations/${quotation.id}`)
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
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-xs text-[var(--bf-text-muted)]">
        <Link to="/quotations" className="hover:text-[var(--bf-text)]">
          ← Quotations
        </Link>
      </div>

      <PageHeader
        eyebrow="Sales & Billing"
        title={isEditing ? 'Edit draft quotation' : 'New quotation'}
        description="Line item prices and tax rules are snapshotted when the quotation is saved."
      />

      {!canWrite && <SuspendedReadOnlyNotice reason={writeDisabledReason} />}

      <FormProvider {...form}>
        <form
          className="space-y-6"
          onSubmit={handleSubmit((values) => {
            if (!canWrite) return
            mutation.mutate(values)
          })}
        >
          {mutation.isError && (
            <Callout.Root color="red">
              <Callout.Text>
                {mutation.error instanceof ApiError
                  ? mutation.error.message
                  : 'Something went wrong. Please try again.'}
              </Callout.Text>
            </Callout.Root>
          )}

          <div className="grid grid-cols-1 gap-4 bf-card p-6 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Customer
              <Controller
                control={control}
                name="customerId"
                render={({ field }) => (
                  <select
                    aria-label="Customer"
                    className="h-9 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)]"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    ref={field.ref}
                  >
                    <option value="">Select a customer</option>
                    {(customers ?? []).map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                )}
              />
              {errors.customerId && (
                <span className="text-xs font-normal text-red-600">{errors.customerId.message}</span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Currency
              <Controller
                control={control}
                name="currencyCode"
                render={({ field }) => (
                  <select
                    aria-label="Currency"
                    className="h-9 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)]"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    name={field.name}
                    ref={field.ref}
                  >
                    <option value="">Select a currency</option>
                    {CURRENCY_OPTIONS.map((option) => (
                      <option key={option.code} value={option.code}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                )}
              />
              {errors.currencyCode && (
                <span className="text-xs font-normal text-red-600">
                  {errors.currencyCode.message}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
              Valid until
              <TextField.Root type="date" {...register('validUntil')} />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)] sm:col-span-3">
              Notes
              <TextArea placeholder="Scope notes or payment terms..." {...register('notes')} />
            </label>
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--bf-text)]">Line items</h2>
            <LineItemTable<QuotationFormValues>
              catalogItems={catalogItems ?? []}
              currencyCode={currencyCode || '—'}
            />
          </div>

          <Button
            type="submit"
            size="3"
            disabled={mutation.isPending || !canWrite}
            title={writeDisabledReason}
            className="w-fit"
          >
            {mutation.isPending
              ? isEditing
                ? 'Saving...'
                : 'Creating...'
              : isEditing
                ? 'Save quotation'
                : 'Create quotation'}
          </Button>
        </form>
      </FormProvider>
    </div>
  )
}
