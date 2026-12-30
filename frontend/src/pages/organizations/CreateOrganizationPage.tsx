import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Callout, Select, TextField } from '@radix-ui/themes'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Controller, useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '../../components/PageHeader.tsx'
import { createOrganization, type OrganizationSummary } from '../../features/organizations/api.ts'
import {
  COUNTRY_OPTIONS,
  createOrganizationSchema,
  CURRENCY_OPTIONS,
  type CreateOrganizationValues,
} from '../../features/organizations/schemas.ts'
import { ApiError } from '../../lib/api.ts'
import { getBrowserTimezone, TIMEZONE_OPTIONS } from '../../lib/intl.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

export function CreateOrganizationPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setCurrentOrganizationId = useOrganizationStore(
    (state) => state.setCurrentOrganizationId,
  )

  const {
    control,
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

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Organization name
          <TextField.Root type="text" placeholder="Northwind Studio LLC" {...register('name')} />
          {errors.name && (
            <span className="text-xs font-normal text-red-600">{errors.name.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Country
          <Controller
            control={control}
            name="countryCode"
            render={({ field }) => (
              <Select.Root value={field.value} onValueChange={field.onChange}>
                <Select.Trigger placeholder="Select a country" />
                <Select.Content>
                  {COUNTRY_OPTIONS.map((option) => (
                    <Select.Item key={option.code} value={option.code}>
                      {option.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            )}
          />
          {errors.countryCode && (
            <span className="text-xs font-normal text-red-600">{errors.countryCode.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Currency
          <Controller
            control={control}
            name="baseCurrency"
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
          {errors.baseCurrency && (
            <span className="text-xs font-normal text-red-600">{errors.baseCurrency.message}</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-[var(--bf-text)]">
          Time zone
          <Controller
            control={control}
            name="timezone"
            render={({ field }) => (
              <Select.Root value={field.value} onValueChange={field.onChange}>
                <Select.Trigger placeholder="Select a time zone" />
                <Select.Content>
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <Select.Item key={tz} value={tz}>
                      {tz}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            )}
          />
          <span className="text-xs font-normal text-[var(--bf-text-muted)]">
            Suggested from your browser. Used for overdue checks, reports, and displayed dates.
          </span>
          {errors.timezone && (
            <span className="text-xs font-normal text-red-600">{errors.timezone.message}</span>
          )}
        </label>

        <Button type="submit" size="3" className="mt-1 w-fit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Creating...' : 'Create organization'}
        </Button>
      </form>
    </div>
  )
}
