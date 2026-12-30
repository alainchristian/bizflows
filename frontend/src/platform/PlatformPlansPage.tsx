import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Callout } from '@radix-ui/themes'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import {
  formatBillingMoney,
  minorToBillingInput,
  parseBillingInputToMinor,
} from '../lib/billing-money.ts'
import { CURRENCY_OPTIONS, getCurrencyDecimals } from '../lib/intl.ts'
import {
  listPlatformPlans,
  PlatformApiError,
  updatePlatformPlan,
  type PlatformPlanItem,
  type PlatformPlanPrice,
} from './api.ts'

interface PriceRowState {
  currency: string
  input: string
}

function buildInitialPriceRows(prices: PlatformPlanPrice[]): PriceRowState[] {
  const hasUsd = prices.some((p) => p.currency === 'USD')
  const normalized = hasUsd
    ? prices
    : [{ currency: 'USD', monthlyPrice: null }, ...prices]
  return normalized.map((p) => ({
    currency: p.currency,
    input: minorToBillingInput(p.monthlyPrice, p.currency),
  }))
}

function PlanEditorCard({ plan }: { plan: PlatformPlanItem }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(plan.name)
  const [priceRows, setPriceRows] = useState<PriceRowState[]>(() =>
    buildInitialPriceRows(plan.prices),
  )
  const [newCurrency, setNewCurrency] = useState('')
  const [maxUsersInput, setMaxUsersInput] = useState(
    plan.maxUsers === null ? '' : String(plan.maxUsers),
  )
  const [maxInvoicesInput, setMaxInvoicesInput] = useState(
    plan.maxInvoicesPerMonth === null ? '' : String(plan.maxInvoicesPerMonth),
  )
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  const existingCurrencies = new Set(priceRows.map((r) => r.currency))
  const addableCurrencies = CURRENCY_OPTIONS.filter((c) => !existingCurrencies.has(c.code))

  const mutation = useMutation({
    mutationFn: (payload: {
      name: string
      prices: PlatformPlanPrice[]
      maxUsers: number | null
      maxInvoicesPerMonth: number | null
    }) => updatePlatformPlan(plan.code, payload),
    onSuccess: (updated) => {
      queryClient.setQueryData<PlatformPlanItem[]>(['platform', 'plans'], (prev) =>
        prev ? prev.map((p) => (p.code === updated.code ? updated : p)) : [updated],
      )
      setPriceRows(buildInitialPriceRows(updated.prices))
      setError(null)
      setSavedNotice(true)
    },
    onError: (err) => {
      setSavedNotice(false)
      setError(err instanceof PlatformApiError ? err.message : 'Failed to update plan.')
    },
  })

  const handleAddCurrency = () => {
    if (!newCurrency || existingCurrencies.has(newCurrency)) return
    setPriceRows((prev) => [...prev, { currency: newCurrency, input: '' }])
    setNewCurrency('')
    setSavedNotice(false)
  }

  const handleRemoveCurrency = (currency: string) => {
    if (currency === 'USD') return
    setPriceRows((prev) => prev.filter((r) => r.currency !== currency))
    setSavedNotice(false)
  }

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setSavedNotice(false)
    setError(null)

    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Plan name is required.')
      return
    }

    const parsedPrices: PlatformPlanPrice[] = []
    try {
      for (const row of priceRows) {
        parsedPrices.push({
          currency: row.currency,
          monthlyPrice: parseBillingInputToMinor(row.input, row.currency),
        })
      }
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
      prices: parsedPrices,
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
          {plan.prices.map((p) => (
            <div key={p.currency}>
              {p.currency}: {formatBillingMoney(p.monthlyPrice, p.currency)}
            </div>
          ))}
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

        <div className="space-y-3 sm:col-span-2">
          <div className="text-xs font-medium text-slate-700">
            Monthly prices by currency (USD is always present; leave blank for not set)
          </div>
          <div className="space-y-2">
            {priceRows.map((row) => {
              const decimals = getCurrencyDecimals(row.currency)
              return (
                <div key={row.currency} className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor={`plan-${plan.code}-price-${row.currency}`}
                    className="w-20 text-xs font-semibold text-slate-700"
                  >
                    {row.currency}
                    {row.currency === 'USD' ? ' (default)' : ''}
                  </label>
                  <input
                    id={`plan-${plan.code}-price-${row.currency}`}
                    aria-label={`Monthly price (${row.currency})`}
                    type="text"
                    inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                    value={row.input}
                    onChange={(e) => {
                      const nextVal = e.target.value
                      setPriceRows((prev) =>
                        prev.map((r) =>
                          r.currency === row.currency ? { ...r, input: nextVal } : r,
                        ),
                      )
                    }}
                    placeholder={decimals === 0 ? 'e.g. 10000' : 'e.g. 15.00'}
                    className="w-48 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
                  />
                  {row.currency !== 'USD' ? (
                    <Button
                      type="button"
                      size="1"
                      variant="soft"
                      color="red"
                      onClick={() => handleRemoveCurrency(row.currency)}
                    >
                      Remove {row.currency}
                    </Button>
                  ) : null}
                </div>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <select
              aria-label={`Add currency for ${plan.code}`}
              value={newCurrency}
              onChange={(e) => setNewCurrency(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
            >
              <option value="">Add currency...</option>
              {addableCurrencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="2"
              variant="soft"
              disabled={!newCurrency}
              onClick={handleAddCurrency}
            >
              Add currency
            </Button>
          </div>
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
          Configure monthly prices per currency (USD default plus any additional currencies) and
          usage limits for Free, Starter, and Business.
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
