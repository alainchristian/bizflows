import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Callout } from '@radix-ui/themes'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import {
  formatBillingMoney,
  minorToBillingInput,
  parseBillingInputToMinor,
} from '../lib/billing-money.ts'
import {
  listPlatformPlans,
  PlatformApiError,
  updatePlatformPlan,
  type PlatformPlanItem,
} from './api.ts'

function PlanEditorCard({ plan }: { plan: PlatformPlanItem }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(plan.name)
  const [rwfInput, setRwfInput] = useState(minorToBillingInput(plan.monthlyPriceRwf, 'RWF'))
  const [usdInput, setUsdInput] = useState(minorToBillingInput(plan.monthlyPriceUsd, 'USD'))
  const [maxUsersInput, setMaxUsersInput] = useState(
    plan.maxUsers === null ? '' : String(plan.maxUsers),
  )
  const [maxInvoicesInput, setMaxInvoicesInput] = useState(
    plan.maxInvoicesPerMonth === null ? '' : String(plan.maxInvoicesPerMonth),
  )
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  const mutation = useMutation({
    mutationFn: (payload: {
      name: string
      monthlyPriceRwf: number | null
      monthlyPriceUsd: number | null
      maxUsers: number | null
      maxInvoicesPerMonth: number | null
    }) => updatePlatformPlan(plan.code, payload),
    onSuccess: (updated) => {
      queryClient.setQueryData<PlatformPlanItem[]>(['platform', 'plans'], (prev) =>
        prev ? prev.map((p) => (p.code === updated.code ? updated : p)) : [updated],
      )
      setError(null)
      setSavedNotice(true)
    },
    onError: (err) => {
      setSavedNotice(false)
      setError(err instanceof PlatformApiError ? err.message : 'Failed to update plan.')
    },
  })

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setSavedNotice(false)
    setError(null)

    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Plan name is required.')
      return
    }

    let monthlyPriceRwf: number | null
    let monthlyPriceUsd: number | null
    try {
      monthlyPriceRwf = parseBillingInputToMinor(rwfInput, 'RWF')
      monthlyPriceUsd = parseBillingInputToMinor(usdInput, 'USD')
    } catch (parseErr) {
      setError(parseErr instanceof Error ? parseErr.message : 'Invalid price.')
      return
    }

    const parseOptionalPositiveInt = (raw: string, label: string): number | null => {
      const t = raw.trim()
      if (!t) return null
      if (!/^\d+$/.test(t) || Number(t) < 1) {
        throw new Error(`${label} must be a positive whole number or blank for unlimited.`)
      }
      return Number(t)
    }

    let maxUsers: number | null
    let maxInvoicesPerMonth: number | null
    try {
      maxUsers = parseOptionalPositiveInt(maxUsersInput, 'Max users')
      maxInvoicesPerMonth = parseOptionalPositiveInt(maxInvoicesInput, 'Max invoices per month')
    } catch (parseErr) {
      setError(parseErr instanceof Error ? parseErr.message : 'Invalid limit.')
      return
    }

    mutation.mutate({
      name: trimmedName,
      monthlyPriceRwf,
      monthlyPriceUsd,
      maxUsers,
      maxInvoicesPerMonth,
    })
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{plan.name}</h2>
          <p className="font-mono text-xs text-slate-500">code: {plan.code}</p>
        </div>
        <div className="text-right text-xs text-slate-600">
          <div>RWF: {formatBillingMoney(plan.monthlyPriceRwf, 'RWF')}</div>
          <div>USD: {formatBillingMoney(plan.monthlyPriceUsd, 'USD')}</div>
        </div>
      </div>

      {error ? (
        <div className="mb-4">
          <Callout.Root color="red" role="alert">
            <Callout.Text>{error}</Callout.Text>
          </Callout.Root>
        </div>
      ) : null}

      {savedNotice ? (
        <div className="mb-4">
          <Callout.Root color="green" role="status">
            <Callout.Text>Saved changes to {plan.code}.</Callout.Text>
          </Callout.Root>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label
            htmlFor={`plan-${plan.code}-name`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Display name
          </label>
          <input
            id={`plan-${plan.code}-name`}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </div>

        <div>
          <label
            htmlFor={`plan-${plan.code}-rwf`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Monthly price (RWF, whole francs — blank = not set)
          </label>
          <input
            id={`plan-${plan.code}-rwf`}
            type="text"
            inputMode="numeric"
            value={rwfInput}
            onChange={(e) => setRwfInput(e.target.value)}
            placeholder="e.g. 10000"
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </div>

        <div>
          <label
            htmlFor={`plan-${plan.code}-usd`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Monthly price (USD, two decimals — blank = not set)
          </label>
          <input
            id={`plan-${plan.code}-usd`}
            type="text"
            inputMode="decimal"
            value={usdInput}
            onChange={(e) => setUsdInput(e.target.value)}
            placeholder="e.g. 15.00"
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </div>

        <div>
          <label
            htmlFor={`plan-${plan.code}-users`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Max users (blank = unlimited)
          </label>
          <input
            id={`plan-${plan.code}-users`}
            type="text"
            inputMode="numeric"
            value={maxUsersInput}
            onChange={(e) => setMaxUsersInput(e.target.value)}
            placeholder="Unlimited"
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </div>

        <div>
          <label
            htmlFor={`plan-${plan.code}-invoices`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            Max invoices / month (blank = unlimited)
          </label>
          <input
            id={`plan-${plan.code}-invoices`}
            type="text"
            inputMode="numeric"
            value={maxInvoicesInput}
            onChange={(e) => setMaxInvoicesInput(e.target.value)}
            placeholder="Unlimited"
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
          />
        </div>
      </div>

      <div className="mt-4 flex justify-end">
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Saving...' : `Save ${plan.name}`}
        </Button>
      </div>
    </form>
  )
}

export function PlatformPlansPage() {
  const plansQuery = useQuery({
    queryKey: ['platform', 'plans'],
    queryFn: listPlatformPlans,
    retry: false,
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Plans</h1>
        <p className="mt-1 text-sm text-slate-600">
          Configure monthly prices in RWF and USD and usage limits for Free, Starter, and Business.
        </p>
      </div>

      {plansQuery.isError ? (
        <QueryErrorBanner
          title="Could not load plans"
          error={plansQuery.error}
          onRetry={() => void plansQuery.refetch()}
        />
      ) : null}

      {plansQuery.isLoading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading plans...
        </div>
      ) : null}

      {plansQuery.data ? (
        <div className="space-y-5">
          {plansQuery.data.map((plan) => (
            <PlanEditorCard key={plan.code} plan={plan} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
