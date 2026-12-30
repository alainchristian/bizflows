import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Callout } from '@radix-ui/themes'
import { Link, useParams } from 'react-router-dom'
import { QueryErrorBanner } from '../components/QueryErrorBanner.tsx'
import {
  formatBillingMoney,
  parseBillingInputToMinor,
} from '../lib/billing-money.ts'
import { CURRENCY_OPTIONS, getCurrencyDecimals } from '../lib/intl.ts'
import {
  cancelPlatformSubscriptionPayment,
  getPlatformOrganization,
  PlatformApiError,
  reactivatePlatformOrganization,
  recordPlatformSubscriptionPayment,
  suspendPlatformOrganization,
  type PlatformSubscriptionPaymentItem,
  type SubscriptionPaymentMethod,
} from './api.ts'

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString()
}

export function PlatformOrganizationDetailPage() {
  const { id } = useParams<{ id: string }>()
  const queryClient = useQueryClient()

  const [suspendDialogOpen, setSuspendDialogOpen] = useState(false)
  const [suspendReason, setSuspendReason] = useState('')
  const [suspendValidationError, setSuspendValidationError] = useState<string | null>(null)
  const [reactivateDialogOpen, setReactivateDialogOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // Record subscription payment form state
  const [payPlan, setPayPlan] = useState<'starter' | 'business'>('starter')
  const [payCurrency, setPayCurrency] = useState<string>('')
  const [payMonths, setPayMonths] = useState('1')
  const [payMethod, setPayMethod] = useState<SubscriptionPaymentMethod>('card')
  const [payReference, setPayReference] = useState('')
  const [payAmount, setPayAmount] = useState('')
  const [payError, setPayError] = useState<string | null>(null)
  const [paySuccess, setPaySuccess] = useState(false)

  // Cancel subscription payment dialog state
  const [cancelTarget, setCancelTarget] = useState<PlatformSubscriptionPaymentItem | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelValidationError, setCancelValidationError] = useState<string | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)

  const orgQuery = useQuery({
    queryKey: ['platform', 'organizations', id],
    queryFn: () => getPlatformOrganization(id!),
    enabled: Boolean(id),
    retry: false,
  })

  const suspendMutation = useMutation({
    mutationFn: (reason: string) => suspendPlatformOrganization(id!, reason),
    onSuccess: (updated) => {
      queryClient.setQueryData(['platform', 'organizations', id], updated)
      void queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations'],
        predicate: (query) => query.queryKey[2] !== id,
      })
      setSuspendDialogOpen(false)
      setSuspendReason('')
      setSuspendValidationError(null)
      setActionError(null)
    },
    onError: (err) => {
      setActionError(
        err instanceof PlatformApiError ? err.message : 'Failed to suspend business.',
      )
    },
  })

  const reactivateMutation = useMutation({
    mutationFn: () => reactivatePlatformOrganization(id!),
    onSuccess: (updated) => {
      queryClient.setQueryData(['platform', 'organizations', id], updated)
      void queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations'],
        predicate: (query) => query.queryKey[2] !== id,
      })
      setReactivateDialogOpen(false)
      setActionError(null)
    },
    onError: (err) => {
      setActionError(
        err instanceof PlatformApiError ? err.message : 'Failed to reactivate business.',
      )
    },
  })

  const paymentMutation = useMutation({
    mutationFn: (payload: {
      planCode: 'starter' | 'business'
      currency: string
      months: number
      method: SubscriptionPaymentMethod
      reference: string
      amount: number
    }) => recordPlatformSubscriptionPayment(id!, payload),
    onSuccess: ({ organization }) => {
      queryClient.setQueryData(['platform', 'organizations', id], organization)
      void queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations'],
        predicate: (query) => query.queryKey[2] !== id,
      })
      setPayReference('')
      setPayAmount('')
      setPayError(null)
      setPaySuccess(true)
    },
    onError: (err) => {
      setPaySuccess(false)
      if (
        err instanceof PlatformApiError &&
        err.code === 'PLAN_CHANGE_NOT_ALLOWED' &&
        err.currentPlan &&
        err.paidUntil
      ) {
        setPayError(
          `Plan changes are only allowed at renewal. Current plan: ${err.currentPlan}, paid until ${formatDateTime(err.paidUntil)}.`,
        )
        return
      }
      setPayError(
        err instanceof PlatformApiError ? err.message : 'Failed to record payment.',
      )
    },
  })

  const cancelPaymentMutation = useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: string; reason: string }) =>
      cancelPlatformSubscriptionPayment(id!, paymentId, reason),
    onSuccess: ({ organization }) => {
      queryClient.setQueryData(['platform', 'organizations', id], organization)
      void queryClient.invalidateQueries({
        queryKey: ['platform', 'organizations'],
        predicate: (query) => query.queryKey[2] !== id,
      })
      void queryClient.invalidateQueries({ queryKey: ['platform', 'overview'] })
      setCancelTarget(null)
      setCancelReason('')
      setCancelValidationError(null)
      setCancelError(null)
    },
    onError: (err) => {
      setCancelError(
        err instanceof PlatformApiError ? err.message : 'Failed to cancel payment.',
      )
    },
  })

  const handleSuspendSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const trimmed = suspendReason.trim()
    if (trimmed.length < 3 || trimmed.length > 500) {
      setSuspendValidationError('Reason must be between 3 and 500 characters.')
      return
    }
    setSuspendValidationError(null)
    setActionError(null)
    suspendMutation.mutate(trimmed)
  }

  const handlePaymentSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setPayError(null)
    setPaySuccess(false)

    if (!payCurrency) {
      setPayError('Select a currency for this payment.')
      return
    }

    const monthsNum = Number(payMonths)
    if (!Number.isInteger(monthsNum) || monthsNum < 1 || monthsNum > 24) {
      setPayError('Months must be a whole number between 1 and 24.')
      return
    }
    const trimmedRef = payReference.trim()
    if (!trimmedRef) {
      setPayError('Payment reference is required.')
      return
    }

    let minorAmount: number | null
    try {
      minorAmount = parseBillingInputToMinor(payAmount, payCurrency)
    } catch (parseErr) {
      setPayError(parseErr instanceof Error ? parseErr.message : 'Invalid amount.')
      return
    }
    if (minorAmount === null || minorAmount <= 0) {
      setPayError('Payment amount must be greater than zero.')
      return
    }

    paymentMutation.mutate({
      planCode: payPlan,
      currency: payCurrency,
      months: monthsNum,
      method: payMethod,
      reference: trimmedRef,
      amount: minorAmount,
    })
  }

  const handleCancelPaymentSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!cancelTarget) return
    const trimmed = cancelReason.trim()
    if (trimmed.length < 1 || trimmed.length > 500) {
      setCancelValidationError('Reason must be between 1 and 500 characters.')
      return
    }
    setCancelValidationError(null)
    setCancelError(null)
    cancelPaymentMutation.mutate({ paymentId: cancelTarget.id, reason: trimmed })
  }

  const org = orgQuery.data
  const latestActivePaymentId = org?.subscriptionPayments?.find((p) => !p.cancelledAt)?.id ?? null

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/platform/organizations"
          className="text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          ← Back to Businesses
        </Link>
      </div>

      {orgQuery.isError ? (
        <QueryErrorBanner
          title="Could not load business details"
          error={orgQuery.error}
          onRetry={() => void orgQuery.refetch()}
        />
      ) : null}

      {orgQuery.isLoading ? (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading business details...
        </div>
      ) : null}

      {org ? (
        <>
          <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                  {org.name}
                </h1>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    org.status === 'suspended'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {org.status === 'suspended' ? 'Suspended' : 'Active'}
                </span>
              </div>
              <p className="text-sm text-slate-600">
                {org.countryCode} · {org.baseCurrency} · {org.timezone}
                {org.industry ? ` · ${org.industry}` : ''}
              </p>
              <p className="text-sm text-slate-700">
                Plan: <span className="font-medium capitalize">{org.planCode}</span> (
                {org.subscriptionState})
                {org.trialEndsAt ? ` · Trial ends ${formatDateTime(org.trialEndsAt)}` : ''}
                {org.paidUntil ? ` · Paid until ${formatDateTime(org.paidUntil)}` : ''}
              </p>
              <p className="text-xs text-slate-500">Created {formatDateTime(org.createdAt)}</p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {org.status === 'active' ? (
                <Button
                  color="red"
                  variant="solid"
                  onClick={() => {
                    setActionError(null)
                    setSuspendValidationError(null)
                    setSuspendDialogOpen(true)
                  }}
                >
                  Suspend business
                </Button>
              ) : (
                <Button
                  color="green"
                  variant="solid"
                  onClick={() => {
                    setActionError(null)
                    setReactivateDialogOpen(true)
                  }}
                >
                  Reactivate business
                </Button>
              )}
            </div>
          </div>

          {actionError ? (
            <Callout.Root color="red" role="alert">
              <Callout.Text>{actionError}</Callout.Text>
            </Callout.Root>
          ) : null}

          {org.status === 'suspended' ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
              <div className="font-semibold">Suspended</div>
              <p className="mt-1">{org.suspendedReason ?? 'No reason recorded.'}</p>
              <p className="mt-2 text-xs text-amber-800">
                Suspended at: {formatDateTime(org.suspendedAt)}
              </p>
            </div>
          ) : null}

          {/* Record Subscription Payment */}
          <form
            onSubmit={handlePaymentSubmit}
            className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
          >
            <h2 className="text-base font-semibold text-slate-900">Record subscription payment</h2>
            <p className="mt-1 text-xs text-slate-500">
              Record a payment in any currency that has a configured monthly price for the selected
              plan.
            </p>

            {payError ? (
              <div className="mt-3">
                <Callout.Root color="red" role="alert">
                  <Callout.Text>{payError}</Callout.Text>
                </Callout.Root>
              </div>
            ) : null}

            {paySuccess ? (
              <div className="mt-3">
                <Callout.Root color="green" role="status">
                  <Callout.Text>Subscription payment recorded.</Callout.Text>
                </Callout.Root>
              </div>
            ) : null}

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="pay-plan" className="mb-1 block text-xs font-medium text-slate-700">
                  Plan
                </label>
                <select
                  id="pay-plan"
                  value={payPlan}
                  onChange={(e) => setPayPlan(e.target.value as 'starter' | 'business')}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="starter">Starter</option>
                  <option value="business">Business</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pay-currency"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Currency
                </label>
                <select
                  id="pay-currency"
                  value={payCurrency}
                  onChange={(e) => setPayCurrency(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="">Select a currency</option>
                  {CURRENCY_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pay-months"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Months (1–24)
                </label>
                <input
                  id="pay-months"
                  type="number"
                  min={1}
                  max={24}
                  value={payMonths}
                  onChange={(e) => setPayMonths(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="pay-method"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Method
                </label>
                <select
                  id="pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as SubscriptionPaymentMethod)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  <option value="card">Card</option>
                  <option value="mobile_money">Mobile Money</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cash">Cash</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pay-amount"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Amount{payCurrency ? ` (${payCurrency})` : ''}
                </label>
                <input
                  id="pay-amount"
                  type="text"
                  inputMode={
                    payCurrency && getCurrencyDecimals(payCurrency) === 0 ? 'numeric' : 'decimal'
                  }
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={
                    payCurrency && getCurrencyDecimals(payCurrency) === 0 ? '10000' : '25.00'
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="pay-reference"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Reference
                </label>
                <input
                  id="pay-reference"
                  type="text"
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder="Payment reference"
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <Button type="submit" disabled={paymentMutation.isPending}>
                {paymentMutation.isPending ? 'Recording...' : 'Record payment'}
              </Button>
            </div>
          </form>

          {/* Subscription Payment History */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Subscription payment history ({org.subscriptionPayments?.length ?? 0})
              </h2>
            </div>
            {!org.subscriptionPayments || org.subscriptionPayments.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">No subscription payments recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Recorded</th>
                      <th className="px-3 py-2.5">Plan</th>
                      <th className="px-3 py-2.5">Amount</th>
                      <th className="px-3 py-2.5">Method</th>
                      <th className="px-3 py-2.5">Reference</th>
                      <th className="px-3 py-2.5">Period</th>
                      <th className="px-3 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {org.subscriptionPayments.map((p) => (
                      <tr key={p.id} className={p.cancelledAt ? 'bg-slate-50/70 text-slate-500' : undefined}>
                        <td className="px-3 py-2.5 text-slate-600">
                          {formatDateTime(p.recordedAt)}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">
                          <span className="capitalize">{p.planCode}</span>
                          <span className="ml-1 font-normal text-slate-500">({p.months} mo)</span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-900">
                          <span className={p.cancelledAt ? 'line-through text-slate-500' : undefined}>
                            {formatBillingMoney(p.amount, p.currency)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{p.method.replace('_', ' ')}</td>
                        <td className="max-w-[160px] break-all px-3 py-2.5 font-mono text-[11px] text-slate-700">
                          {p.reference}
                        </td>
                        <td className="px-3 py-2.5 text-[11px] leading-snug text-slate-600">
                          <div>{formatDateTime(p.periodStart)}</div>
                          <div>→ {formatDateTime(p.periodEnd)}</div>
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          {p.cancelledAt ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">
                                Cancelled
                              </span>
                              {p.cancellationReason ? (
                                <p className="max-w-[180px] break-words text-slate-600">
                                  Reason: {p.cancellationReason}
                                </p>
                              ) : null}
                            </div>
                          ) : p.id === latestActivePaymentId ? (
                            <Button
                              type="button"
                              size="1"
                              color="red"
                              variant="soft"
                              onClick={() => {
                                setCancelTarget(p)
                                setCancelReason('')
                                setCancelValidationError(null)
                                setCancelError(null)
                              }}
                            >
                              Cancel payment
                            </Button>
                          ) : (
                            <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">
                              Active
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Members ({org.members.length})
              </h2>
            </div>
            {org.members.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">No members found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {org.members.map((member) => (
                      <tr key={member.userId}>
                        <td className="px-4 py-3 font-medium text-slate-900">{member.fullName}</td>
                        <td className="px-4 py-3 text-slate-600">{member.email}</td>
                        <td className="px-4 py-3 capitalize text-slate-700">{member.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {suspendDialogOpen ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="suspend-dialog-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            >
              <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
                <h2 id="suspend-dialog-title" className="text-lg font-semibold text-slate-900">
                  Suspend {org.name}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  The business will be able to view and download records, but cannot make changes
                  until reactivated.
                </p>

                <form onSubmit={handleSuspendSubmit} className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="suspend-reason"
                      className="mb-1 block text-sm font-medium text-slate-800"
                    >
                      Reason (required, 3–500 characters)
                    </label>
                    <textarea
                      id="suspend-reason"
                      rows={3}
                      value={suspendReason}
                      onChange={(e) => {
                        setSuspendReason(e.target.value)
                        if (suspendValidationError) setSuspendValidationError(null)
                      }}
                      placeholder="Explain why this business is being suspended..."
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                    {suspendValidationError ? (
                      <p role="alert" className="mt-1 text-xs text-red-600">
                        {suspendValidationError}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="soft"
                      color="gray"
                      onClick={() => setSuspendDialogOpen(false)}
                      disabled={suspendMutation.isPending}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" color="red" disabled={suspendMutation.isPending}>
                      {suspendMutation.isPending ? 'Suspending...' : 'Confirm suspension'}
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          ) : null}

          {reactivateDialogOpen ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="reactivate-dialog-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            >
              <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
                <h2 id="reactivate-dialog-title" className="text-lg font-semibold text-slate-900">
                  Reactivate {org.name}?
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  This will restore full write access for {org.name} and resume scheduled overdue
                  invoice checks on the next run.
                </p>

                <div className="mt-5 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="soft"
                    color="gray"
                    onClick={() => setReactivateDialogOpen(false)}
                    disabled={reactivateMutation.isPending}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    color="green"
                    disabled={reactivateMutation.isPending}
                    onClick={() => reactivateMutation.mutate()}
                  >
                    {reactivateMutation.isPending ? 'Reactivating...' : 'Confirm reactivation'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {cancelTarget ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="cancel-payment-dialog-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            >
              <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
                <h2
                  id="cancel-payment-dialog-title"
                  className="text-lg font-semibold text-slate-900"
                >
                  Cancel subscription payment
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Cancel payment <span className="font-mono">{cancelTarget.reference}</span> (
                  {formatBillingMoney(cancelTarget.amount, cancelTarget.currency)},{' '}
                  {cancelTarget.planCode}) and restore the subscription to its previous state?
                </p>

                {cancelError ? (
                  <div className="mt-3">
                    <Callout.Root color="red" role="alert">
                      <Callout.Text>{cancelError}</Callout.Text>
                    </Callout.Root>
                  </div>
                ) : null}

                <form onSubmit={handleCancelPaymentSubmit} className="mt-4 space-y-4">
                  <div>
                    <label
                      htmlFor="cancel-payment-reason"
                      className="mb-1 block text-sm font-medium text-slate-800"
                    >
                      Reason (required, 1–500 characters)
                    </label>
                    <textarea
                      id="cancel-payment-reason"
                      rows={3}
                      value={cancelReason}
                      onChange={(e) => {
                        setCancelReason(e.target.value)
                        if (cancelValidationError) setCancelValidationError(null)
                      }}
                      placeholder="Explain why this payment is being cancelled..."
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                    {cancelValidationError ? (
                      <p role="alert" className="mt-1 text-xs text-red-600">
                        {cancelValidationError}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="soft"
                      color="gray"
                      onClick={() => setCancelTarget(null)}
                      disabled={cancelPaymentMutation.isPending}
                    >
                      Keep payment
                    </Button>
                    <Button
                      type="submit"
                      color="red"
                      disabled={cancelPaymentMutation.isPending}
                    >
                      {cancelPaymentMutation.isPending ? 'Cancelling...' : 'Confirm cancellation'}
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
