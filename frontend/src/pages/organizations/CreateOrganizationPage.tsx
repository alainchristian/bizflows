import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, TextField } from '@radix-ui/themes'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '../../components/PageHeader.tsx'
import { createOrganization, type OrganizationSummary } from '../../features/organizations/api.ts'
import {
  COUNTRY_OPTIONS,
  createOrganizationSchema,
  CURRENCY_OPTIONS,
  type CreateOrganizationValues,
} from '../../features/organizations/schemas.ts'
import { useCanCreateOrganization } from '../../features/organizations/use-organization-write-access.ts'
import { ApiError } from '../../lib/api.ts'
import { getBrowserTimezone, TIMEZONE_OPTIONS } from '../../lib/intl.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

export function CreateOrganizationPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setCurrentOrganizationId = useOrganizationStore(
    (state) => state.setCurrentOrganizationId,
  )
  const { canCreate, disabledReason } = useCanCreateOrganization()

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateOrganizationValues>({
    resolver: zodResolver(createOrganizationSchema),
    defaultValues: {
      name: '',
      countryCode: '',
      baseCurrency: '',
      timezone: getBrowserTimezone(),
    },
  })

  const mutation = useMutation({
    mutationFn: createOrganization,
    onSuccess: async (organization) => {
      queryClient.setQueryData<OrganizationSummary[]>(['organizations'], (prev) => {
        if (!prev) return [organization]
        return prev.some((o) => o.id === organization.id) ? prev : [...prev, organization]
      })
      setCurrentOrganizationId(organization.id)
      await queryClient.invalidateQueries({ queryKey: ['organizations'] })
      navigate('/account')
    },
  })

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader
        eyebrow="Workspace"
        title="Create your organization"
        description="Set the entity name, country, default billing currency, and business time zone."
      />

      <form
        className="mt-6 flex flex-col gap-5 bf-card p-6"
        onSubmit={handleSubmit((values) => {
          if (!canCreate) return
          mutation.mutate(values)
        })}
      >
        {!canCreate && disabledReason ? (
          <Callout.Root color="amber" role="status">
            <Callout.Text>{disabledReason}</Callout.Text>
          </Callout.Root>
        ) : null}

        {mutation.isError && (
          <Callout.Root color="red">
            <Callout.Text>
              {mutation.error instanceof ApiError
                ? mutation.error.message
                : 'Something went wrong. Please try again.'}
            </Callout.Text>
          </Callout.Root>
        )}

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Organization name
          <TextField.Root type="text" placeholder="Northwind Studio LLC" {...register('name')} />
          {errors.name && (
            <span className="text-xs font-normal text-red-600">{errors.name.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Country
          <select
            className="h-9 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)]"
            {...register('countryCode')}
          >
            <option value="">Select a country</option>
            {COUNTRY_OPTIONS.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
          {errors.countryCode && (
            <span className="text-xs font-normal text-red-600">{errors.countryCode.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Currency
          <select
            className="h-9 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)]"
            {...register('baseCurrency')}
          >
            <option value="">Select a currency</option>
            {CURRENCY_OPTIONS.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
          {errors.baseCurrency && (
            <span className="text-xs font-normal text-red-600">{errors.baseCurrency.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Time zone
          <select
            className="h-9 rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 text-sm font-normal text-[var(--bf-text)]"
            {...register('timezone')}
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-[var(--bf-text-muted)]">
            Suggested from your browser. Used for overdue checks, reports, and displayed dates.
          </span>
          {errors.timezone && (
            <span className="text-xs font-normal text-red-600">{errors.timezone.message}</span>
          )}
        </label>

        <Button
          type="submit"
          size="3"
          className="mt-1 w-fit"
          disabled={mutation.isPending || !canCreate}
          title={disabledReason}
        >
          {mutation.isPending ? 'Creating...' : 'Create organization'}
        </Button>
      </form>
    </div>
  )
}
