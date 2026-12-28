import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, Select, TextArea, TextField } from '@radix-ui/themes'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Controller, FormProvider, useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { LineItemTable } from '../../components/LineItemTable.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { listCatalogItems } from '../../features/catalog/api.ts'
import { listCustomers } from '../../features/crm/api.ts'
import { CURRENCY_OPTIONS } from '../../features/organizations/schemas.ts'
import { createInvoice } from '../../features/invoicing/api.ts'
import { invoiceFormSchema, type InvoiceFormValues } from '../../features/invoicing/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

export function InvoiceBuilderPage() {
  const navigate = useNavigate()
  const currentOrganizationId = useOrganizationStore((state) => state.currentOrganizationId)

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

  const form = useForm<InvoiceFormValues>({
    resolver: zodResolver(invoiceFormSchema),
    defaultValues: {
      customerId: '',
      currencyCode: '',
      dueDate: '',
      notes: undefined,
      items: [{ catalogItemId: '', quantity: '1' }],
    },
  })
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
    watch,
  } = form
  const currencyCode = watch('currencyCode')

  const mutation = useMutation({
    mutationFn: (values: InvoiceFormValues) =>
      createInvoice({
        customerId: values.customerId,
        currencyCode: values.currencyCode,
        dueDate: values.dueDate,
        notes: values.notes,
        items: values.items.map((item) => ({
          catalogItemId: item.catalogItemId,
          quantity: Number(item.quantity),
        })),
      }),
    onSuccess: (invoice) => navigate(`/invoices/${invoice.id}`),
  })

  if (currentOrganizationId === null) {
    return (
      <div className="border border-[var(--color-ink)] bg-[var(--color-surface)] p-6 text-sm text-[var(--color-ink-secondary)]">
        Create or select an organization first.
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="text-xs text-[var(--color-ink-muted)]">
        <Link to="/invoices" className="hover:text-[var(--color-ink)]">
          ← Invoices
        </Link>
      </div>

      <PageHeader
        eyebrow="Sales & Billing"
        title="New invoice"
        description="Assigns the next sequential invoice number and snapshots all line item pricing."
      />

      <FormProvider {...form}>
        <form
          className="space-y-6"
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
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

          <div className="grid grid-cols-1 gap-4 border border-[var(--color-ink)] bg-[var(--color-surface)] p-6 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
              Customer
              <Controller
                control={control}
                name="customerId"
                render={({ field }) => (
                  <Select.Root value={field.value} onValueChange={field.onChange}>
                    <Select.Trigger placeholder="Select a customer" />
                    <Select.Content>
                      {(customers ?? []).map((customer) => (
                        <Select.Item key={customer.id} value={customer.id}>
                          {customer.name}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                )}
              />
              {errors.customerId && (
                <span className="text-xs font-normal text-red-600">{errors.customerId.message}</span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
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

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)]">
              Due date
              <TextField.Root type="date" {...register('dueDate')} />
              {errors.dueDate && (
                <span className="text-xs font-normal text-red-600">{errors.dueDate.message}</span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--color-ink)] sm:col-span-3">
              Notes
              <TextArea placeholder="Bank details or payment instructions..." {...register('notes')} />
            </label>
          </div>

          <div className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--color-ink)]">Line items</h2>
            <LineItemTable<InvoiceFormValues>
              catalogItems={catalogItems ?? []}
              currencyCode={currencyCode || '—'}
            />
          </div>

          <Button type="submit" size="3" disabled={mutation.isPending} className="w-fit">
            {mutation.isPending ? 'Creating...' : 'Create invoice'}
          </Button>
        </form>
      </FormProvider>
    </div>
  )
}
