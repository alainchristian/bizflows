import { Badge, Button, Callout, TextField } from '@radix-ui/themes'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiErrorMessage } from '../../components/ApiErrorMessage.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { QueryErrorBanner } from '../../components/QueryErrorBanner.tsx'
import { SlideOver } from '../../components/SlideOver.tsx'
import { SuspendedReadOnlyNotice } from '../../components/SuspendedReadOnlyNotice.tsx'
import {
  createExpense,
  createExpenseCategory,
  EXPENSE_PAYMENT_METHOD_LABELS,
  listExpenseCategories,
  listExpenses,
  updateExpense,
  updateExpenseCategory,
  voidExpense,
  type ExpenseCategory,
  type ExpenseItem,
  type ExpensePaymentMethod,
  type ExpenseStatus,
} from '../../features/expenses/api.ts'
import { getCurrentOrganization } from '../../features/organizations/api.ts'
import { useCurrentOrganizationRole } from '../../features/organizations/use-current-org-role.ts'
import { useOrganizationWriteAccess } from '../../features/organizations/use-organization-write-access.ts'
import {
  CURRENCY_OPTIONS,
  formatAmountInput,
  formatMoney,
  getCurrencyDecimals,
  parseAmountToMinor,
} from '../../lib/intl.ts'
import { useOrganizationStore } from '../../stores/organization-store.ts'

const PAYMENT_METHOD_OPTIONS = Object.entries(EXPENSE_PAYMENT_METHOD_LABELS) as Array<
  [ExpensePaymentMethod, string]
>

function todayIsoDate(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function ExpensesPage() {
  const queryClient = useQueryClient()
  const currentOrganizationId = useOrganizationStore((s) => s.currentOrganizationId)
  const { role } = useCurrentOrganizationRole()
  const { isSuspended, writeDisabledReason } = useOrganizationWriteAccess()
  const canManage = role === 'owner' || role === 'admin'
  const isMember = role === 'member'

  // Filters & pagination
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [currencyFilter, setCurrencyFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<ExpenseStatus | ''>('')
  const [page, setPage] = useState(1)

  // Add / edit slide-over state
  const [formOpen, setFormOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null)
  const [expenseDate, setExpenseDate] = useState(todayIsoDate())
  const [categoryId, setCategoryId] = useState('')
  const [description, setDescription] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [supplierName, setSupplierName] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod | ''>('')
  const [reference, setReference] = useState('')
  const [formValidationError, setFormValidationError] = useState<string | null>(null)
  const submitLockRef = useRef(false)

  // Void dialog state
  const [voidTarget, setVoidTarget] = useState<ExpenseItem | null>(null)
  const [voidReason, setVoidReason] = useState('')

  // Categories slide-over state
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renamingName, setRenamingName] = useState('')
  const categorySubmitLockRef = useRef(false)

  const orgQuery = useQuery({
    queryKey: ['organizations', 'current', currentOrganizationId],
    queryFn: getCurrentOrganization,
    enabled: currentOrganizationId !== null,
  })
  const isSubscriptionExpired = orgQuery.data?.subscription?.state === 'expired'
  const isReadOnly = isSuspended || isSubscriptionExpired
  const readOnlyReason = isSuspended
    ? writeDisabledReason
    : isSubscriptionExpired
      ? 'Your subscription has ended. View and export remain available, but changes are disabled until you choose a plan.'
      : undefined

  const categoriesQuery = useQuery({
    queryKey: ['expenses', 'categories', currentOrganizationId, canManage],
    queryFn: () => listExpenseCategories(canManage ? true : false),
    enabled: currentOrganizationId !== null,
  })

  const activeCategories = (categoriesQuery.data ?? []).filter((c) => !c.isArchived)

  const expensesQuery = useQuery({
    queryKey: [
      'expenses',
      'list',
      currentOrganizationId,
      from,
      to,
      categoryFilter,
      currencyFilter,
      statusFilter,
      page,
    ],
    queryFn: () =>
      listExpenses({
        from: from || undefined,
        to: to || undefined,
        categoryId: categoryFilter || undefined,
        currencyCode: currencyFilter || undefined,
        status: statusFilter || undefined,
        page,
        pageSize: 20,
      }),
    enabled: currentOrganizationId !== null,
    placeholderData: keepPreviousData,
  })

  const invalidateExpenses = async () => {
    await queryClient.invalidateQueries({ queryKey: ['expenses'] })
    await queryClient.invalidateQueries({ queryKey: ['reports'] })
  }

  const createMutation = useMutation({
    mutationFn: createExpense,
    onSuccess: async () => {
      await invalidateExpenses()
      setFormOpen(false)
      setEditingExpense(null)
    },
    onSettled: () => {
      submitLockRef.current = false
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof updateExpense>[1] }) =>
      updateExpense(id, body),
    onSuccess: async () => {
      await invalidateExpenses()
      setFormOpen(false)
      setEditingExpense(null)
    },
    onSettled: () => {
      submitLockRef.current = false
    },
  })

  const voidMutation = useMutation({
    mutationFn: ({ id, reason, version }: { id: string; reason: string; version: number }) =>
      voidExpense(id, { reason, version }),
    onSuccess: async () => {
      await invalidateExpenses()
      setVoidTarget(null)
      setVoidReason('')
    },
  })

  const createCategoryMutation = useMutation({
    mutationFn: createExpenseCategory,
    onSuccess: async () => {
      setNewCategoryName('')
      await queryClient.invalidateQueries({ queryKey: ['expenses', 'categories'] })
    },
    onSettled: () => {
      categorySubmitLockRef.current = false
    },
  })

  const updateCategoryMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: { name?: string; isArchived?: boolean } }) =>
      updateExpenseCategory(id, body),
    onSuccess: async () => {
      setRenamingId(null)
      setRenamingName('')
      await invalidateExpenses()
    },
  })

  const openAddForm = () => {
    setEditingExpense(null)
    setExpenseDate(todayIsoDate())
    setCategoryId(activeCategories[0]?.id ?? '')
    setDescription('')
    setAmountInput('')
    setCurrencyCode(orgQuery.data?.baseCurrency ?? 'USD')
    setSupplierName('')
    setPaymentMethod('')
    setReference('')
    setFormValidationError(null)
    createMutation.reset()
    updateMutation.reset()
    setFormOpen(true)
  }

  const openEditForm = (item: ExpenseItem) => {
    setEditingExpense(item)
    setExpenseDate(item.expenseDate)
    setCategoryId(item.categoryId)
    setDescription(item.description)
    setAmountInput(formatAmountInput(item.amount, item.currencyCode))
    setCurrencyCode(item.currencyCode)
    setSupplierName(item.supplierName ?? '')
    setPaymentMethod(item.paymentMethod ?? '')
    setReference(item.reference ?? '')
    setFormValidationError(null)
    createMutation.reset()
    updateMutation.reset()
    setFormOpen(true)
  }

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault()
    if (submitLockRef.current || createMutation.isPending || updateMutation.isPending) {
      return
    }
    setFormValidationError(null)

    if (!expenseDate) {
      setFormValidationError('Please select a date.')
      return
    }
    if (!categoryId) {
      setFormValidationError('Please select a category.')
      return
    }
    const trimmedDesc = description.trim()
    if (!trimmedDesc) {
      setFormValidationError('Please enter a description.')
      return
    }

    let amountMinor: number | null
    try {
      amountMinor = parseAmountToMinor(amountInput, currencyCode)
    } catch (err) {
      setFormValidationError(err instanceof Error ? err.message : 'Enter a valid amount.')
      return
    }
    if (amountMinor === null || amountMinor <= 0) {
      setFormValidationError('Amount must be greater than zero.')
      return
    }

    submitLockRef.current = true
    const payload = {
      expenseDate,
      categoryId,
      description: trimmedDesc,
      amount: amountMinor,
      currencyCode,
      supplierName: supplierName.trim() || null,
      paymentMethod: paymentMethod || null,
      reference: reference.trim() || null,
    }

    if (editingExpense) {
      updateMutation.mutate({
        id: editingExpense.id,
        body: { ...payload, version: editingExpense.version },
      })
    } else {
      createMutation.mutate(payload)
    }
  }

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault()
    if (categorySubmitLockRef.current || createCategoryMutation.isPending) return
    const trimmed = newCategoryName.trim()
    if (!trimmed) return
    categorySubmitLockRef.current = true
    createCategoryMutation.mutate(trimmed)
  }

  if (currentOrganizationId === null) {
    return (
      <div className="bf-card p-6 text-sm text-[var(--bf-text-secondary)]">
        Create or select an organization first.{' '}
        <Link to="/organizations/new" className="font-medium text-[var(--bf-brand)] hover:underline">
          Create organization
        </Link>
      </div>
    )
  }

  const data = expensesQuery.data
  const items = data?.items ?? []
  const pagination = data?.pagination
  const totalsByCurrency = data?.totalsByCurrency ?? []
  const activeDecimals = getCurrencyDecimals(currencyCode)
  const isSaving = createMutation.isPending || updateMutation.isPending

  // When editing an expense whose category was later archived, keep it selectable as the current value
  const selectableCategories: ExpenseCategory[] = (() => {
    if (!editingExpense) return activeCategories
    const all = categoriesQuery.data ?? []
    const current = all.find((c) => c.id === editingExpense.categoryId)
    if (current && current.isArchived && !activeCategories.some((c) => c.id === current.id)) {
      return [current, ...activeCategories]
    }
    return activeCategories
  })()

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Finance"
        title="Expenses"
        description={
          isMember
            ? 'Record your business expenses and view your own expense history.'
            : 'Track business spending by category and currency.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManage ? (
              <Button
                variant="soft"
                onClick={() => {
                  createCategoryMutation.reset()
                  updateCategoryMutation.reset()
                  setCategoriesOpen(true)
                }}
              >
                Manage categories
              </Button>
            ) : null}
            <Button disabled={isReadOnly} onClick={openAddForm}>
              Add expense
            </Button>
          </div>
        }
      />

      {isReadOnly ? <SuspendedReadOnlyNotice reason={readOnlyReason} /> : null}

      {isMember ? (
        <Callout.Root color="blue" size="1">
          <Callout.Text>
            Showing your own recorded expenses and totals. Contact an organization admin or owner
            to edit or void an expense.
          </Callout.Text>
        </Callout.Root>
      ) : null}

      {/* Totals strip across the full filtered set */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {totalsByCurrency.length === 0 ? (
          <div className="bf-card p-4">
            <div className="text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
              Filtered total (recorded)
            </div>
            <div className="font-numeric mt-1.5 text-xl font-semibold text-[var(--bf-text)]">
              {formatMoney(0, orgQuery.data?.baseCurrency ?? 'USD')}
            </div>
            <div className="mt-1 text-xs text-[var(--bf-text-muted)]">0 recorded expenses</div>
          </div>
        ) : (
          totalsByCurrency.map((tot) => (
            <div key={tot.currencyCode} className="bf-card p-4">
              <div className="text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
                Total ({tot.currencyCode})
              </div>
              <div className="font-numeric mt-1.5 text-xl font-semibold text-[var(--bf-text)]">
                {formatMoney(tot.totalAmount, tot.currencyCode)}
              </div>
              <div className="mt-1 text-xs text-[var(--bf-text-muted)]">
                {tot.count} recorded {tot.count === 1 ? 'expense' : 'expenses'}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Filters */}
      <div className="bf-card p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label
              htmlFor="expense-filter-from"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              From date
            </label>
            <input
              id="expense-filter-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value)
                setPage(1)
              }}
              className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
            />
          </div>
          <div>
            <label
              htmlFor="expense-filter-to"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              To date
            </label>
            <input
              id="expense-filter-to"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value)
                setPage(1)
              }}
              className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
            />
          </div>
          <div>
            <label
              htmlFor="expense-filter-category"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              Category
            </label>
            <select
              id="expense-filter-category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value)
                setPage(1)
              }}
              className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
            >
              <option value="">All categories</option>
              {(categoriesQuery.data ?? []).map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {cat.isArchived ? ' (archived)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="expense-filter-currency"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              Currency
            </label>
            <select
              id="expense-filter-currency"
              value={currencyFilter}
              onChange={(e) => {
                setCurrencyFilter(e.target.value)
                setPage(1)
              }}
              className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
            >
              <option value="">All currencies</option>
              {CURRENCY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="expense-filter-status"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              Status
            </label>
            <select
              id="expense-filter-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as ExpenseStatus | '')
                setPage(1)
              }}
              className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-2.5 py-1.5 text-sm text-[var(--bf-text)]"
            >
              <option value="">All statuses</option>
              <option value="recorded">Recorded</option>
              <option value="void">Voided</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button
              variant="soft"
              color="gray"
              className="w-full"
              onClick={() => {
                setFrom('')
                setTo('')
                setCategoryFilter('')
                setCurrencyFilter('')
                setStatusFilter('')
                setPage(1)
              }}
            >
              Clear filters
            </Button>
          </div>
        </div>
      </div>

      {expensesQuery.isError ? (
        <QueryErrorBanner
          title="Could not load expenses"
          error={expensesQuery.error}
          onRetry={() => void expensesQuery.refetch()}
        />
      ) : null}

      {/* Expenses table */}
      <div className="bf-card overflow-hidden">
        {expensesQuery.isLoading ? (
          <div className="p-6 text-sm text-[var(--bf-text-muted)]">Loading expenses...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-[var(--bf-text)]">No expenses found</p>
            <p className="mt-1 text-xs text-[var(--bf-text-muted)]">
              Record your first expense or adjust your filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--bf-border)] bg-[var(--bf-bg)]/60 text-xs font-medium uppercase tracking-wider text-[var(--bf-text-muted)]">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5">Supplier</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  {canManage ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bf-border)]">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bf-bg)]/40">
                    <td className="whitespace-nowrap px-4 py-3 text-[var(--bf-text-secondary)]">
                      {item.expenseDate}
                    </td>
                    <td className="px-4 py-3 text-[var(--bf-text)]">
                      <span>{item.categoryName}</span>
                      {item.categoryArchived ? (
                        <span className="ml-1.5 text-xs text-[var(--bf-text-muted)]">(archived)</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-[var(--bf-text)]">
                      <div className="font-medium">{item.description}</div>
                      {item.reference ? (
                        <div className="text-xs text-[var(--bf-text-muted)]">
                          Ref: {item.reference}
                        </div>
                      ) : null}
                      {item.status === 'void' && item.voidReason ? (
                        <div className="mt-0.5 text-xs text-[var(--bf-danger)]">
                          Void reason: {item.voidReason}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-[var(--bf-text-secondary)]">
                      {item.supplierName ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge color={item.status === 'void' ? 'red' : 'green'} variant="soft">
                        {item.status === 'void' ? 'Voided' : 'Recorded'}
                      </Badge>
                    </td>
                    <td
                      className={`font-numeric whitespace-nowrap px-4 py-3 text-right font-medium ${
                        item.status === 'void'
                          ? 'text-[var(--bf-text-muted)] line-through'
                          : 'text-[var(--bf-text)]'
                      }`}
                    >
                      {formatMoney(item.amount, item.currencyCode)}
                    </td>
                    {canManage ? (
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {item.status === 'recorded' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="1"
                              variant="soft"
                              disabled={isReadOnly}
                              onClick={() => openEditForm(item)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="1"
                              variant="soft"
                              color="red"
                              disabled={isReadOnly}
                              onClick={() => {
                                voidMutation.reset()
                                setVoidTarget(item)
                                setVoidReason('')
                              }}
                            >
                              Void
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--bf-text-muted)]">—</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination && pagination.totalItems > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--bf-border)] bg-[var(--bf-bg)]/60 px-4 py-3 text-xs text-[var(--bf-text-secondary)]">
            <span>
              Page {pagination.page} of {Math.max(1, pagination.totalPages)} (
              {pagination.totalItems} total)
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="1"
                variant="soft"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="1"
                variant="soft"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Add / Edit Expense SlideOver */}
      <SlideOver
        open={formOpen}
        onClose={() => {
          if (!isSaving) setFormOpen(false)
        }}
        title={editingExpense ? 'Edit expense' : 'Add expense'}
        description={
          editingExpense
            ? 'Update the details of this recorded expense.'
            : 'Record a business expense in any supported currency.'
        }
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          {formValidationError ? (
            <Callout.Root color="red" role="alert">
              <Callout.Text>{formValidationError}</Callout.Text>
            </Callout.Root>
          ) : null}
          {createMutation.error ? <ApiErrorMessage error={createMutation.error} /> : null}
          {updateMutation.error ? <ApiErrorMessage error={updateMutation.error} /> : null}

          <div>
            <label
              htmlFor="expense-date"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              Date *
            </label>
            <input
              id="expense-date"
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 py-2 text-sm text-[var(--bf-text)]"
            />
          </div>

          <div>
            <label
              htmlFor="expense-category"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              Category *
            </label>
            <select
              id="expense-category"
              required
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 py-2 text-sm text-[var(--bf-text)]"
            >
              <option value="" disabled>
                Select category
              </option>
              {selectableCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {cat.isArchived ? ' (archived)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="expense-description"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              Description *
            </label>
            <TextField.Root
              id="expense-description"
              required
              maxLength={500}
              placeholder="e.g. Monthly office rent"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="expense-amount"
                className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
              >
                Amount ({activeDecimals === 0 ? 'whole units' : `up to ${activeDecimals} decimals`}) *
              </label>
              <TextField.Root
                id="expense-amount"
                required
                inputMode="decimal"
                placeholder={activeDecimals === 0 ? '1500' : '49.95'}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="expense-currency"
                className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
              >
                Currency *
              </label>
              <select
                id="expense-currency"
                required
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value)}
                className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 py-2 text-sm text-[var(--bf-text)]"
              >
                {CURRENCY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="expense-supplier"
              className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
            >
              Supplier name (optional)
            </label>
            <TextField.Root
              id="expense-supplier"
              maxLength={200}
              placeholder="e.g. Acme Property Management"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="expense-method"
                className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
              >
                Payment method (optional)
              </label>
              <select
                id="expense-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod | '')}
                className="w-full rounded-md border border-[var(--bf-border)] bg-[var(--bf-surface)] px-3 py-2 text-sm text-[var(--bf-text)]"
              >
                <option value="">Not specified</option>
                {PAYMENT_METHOD_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="expense-reference"
                className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
              >
                Reference (optional)
              </label>
              <TextField.Root
                id="expense-reference"
                maxLength={120}
                placeholder="e.g. INV-2026-01"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="soft"
              color="gray"
              disabled={isSaving}
              onClick={() => setFormOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || isReadOnly}>
              {isSaving ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Void confirmation dialog */}
      <SlideOver
        open={voidTarget !== null}
        onClose={() => {
          if (!voidMutation.isPending) setVoidTarget(null)
        }}
        title="Void expense"
        description="Voided expenses stay visible for auditability, are excluded from every total, and cannot be edited or voided again."
      >
        {voidTarget ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (voidMutation.isPending) return
              const trimmed = voidReason.trim()
              if (!trimmed) return
              voidMutation.mutate({
                id: voidTarget.id,
                reason: trimmed,
                version: voidTarget.version,
              })
            }}
            className="space-y-4"
          >
            <div className="rounded-md border border-[var(--bf-border)] bg-[var(--bf-bg)]/60 p-3 text-sm">
              <div className="font-medium text-[var(--bf-text)]">{voidTarget.description}</div>
              <div className="mt-1 text-xs text-[var(--bf-text-secondary)]">
                {voidTarget.expenseDate} · {voidTarget.categoryName} ·{' '}
                {formatMoney(voidTarget.amount, voidTarget.currencyCode)}
              </div>
            </div>

            {voidMutation.error ? <ApiErrorMessage error={voidMutation.error} /> : null}

            <div>
              <label
                htmlFor="void-expense-reason"
                className="mb-1 block text-xs font-medium text-[var(--bf-text-secondary)]"
              >
                Reason for voiding *
              </label>
              <TextField.Root
                id="void-expense-reason"
                required
                maxLength={500}
                placeholder="e.g. Entered twice by mistake"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="soft"
                color="gray"
                disabled={voidMutation.isPending}
                onClick={() => setVoidTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                color="red"
                disabled={voidMutation.isPending || !voidReason.trim() || isReadOnly}
              >
                {voidMutation.isPending ? 'Voiding...' : 'Confirm void'}
              </Button>
            </div>
          </form>
        ) : null}
      </SlideOver>

      {/* Manage Categories SlideOver (Owner/Admin only) */}
      {canManage ? (
        <SlideOver
          open={categoriesOpen}
          onClose={() => setCategoriesOpen(false)}
          title="Expense categories"
          description="Create, rename, or archive categories. Archived categories stay on older expenses and cannot be chosen for new ones."
        >
          <div className="space-y-4">
            <form onSubmit={handleAddCategory} className="flex gap-2">
              <div className="flex-1">
                <label htmlFor="new-expense-category" className="sr-only">
                  New category name
                </label>
                <TextField.Root
                  id="new-expense-category"
                  placeholder="New category name"
                  maxLength={100}
                  disabled={isReadOnly}
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                disabled={
                  isReadOnly || createCategoryMutation.isPending || !newCategoryName.trim()
                }
              >
                Add
              </Button>
            </form>

            {createCategoryMutation.error ? (
              <ApiErrorMessage error={createCategoryMutation.error} />
            ) : null}
            {updateCategoryMutation.error ? (
              <ApiErrorMessage error={updateCategoryMutation.error} />
            ) : null}

            <ul className="divide-y divide-[var(--bf-border)] rounded-md border border-[var(--bf-border)]">
              {(categoriesQuery.data ?? []).map((cat) => (
                <li
                  key={cat.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                >
                  {renamingId === cat.id ? (
                    <form
                      className="flex flex-1 items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const trimmed = renamingName.trim()
                        if (!trimmed) return
                        updateCategoryMutation.mutate({ id: cat.id, body: { name: trimmed } })
                      }}
                    >
                      <TextField.Root
                        aria-label="Rename category"
                        className="flex-1"
                        maxLength={100}
                        value={renamingName}
                        onChange={(e) => setRenamingName(e.target.value)}
                      />
                      <Button
                        size="1"
                        type="submit"
                        disabled={updateCategoryMutation.isPending || !renamingName.trim()}
                      >
                        Save
                      </Button>
                      <Button
                        size="1"
                        type="button"
                        variant="soft"
                        color="gray"
                        onClick={() => setRenamingId(null)}
                      >
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--bf-text)]">{cat.name}</span>
                        {cat.isArchived ? (
                          <Badge color="gray" variant="soft">
                            Archived
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="1"
                          variant="soft"
                          disabled={isReadOnly}
                          onClick={() => {
                            setRenamingId(cat.id)
                            setRenamingName(cat.name)
                          }}
                        >
                          Rename
                        </Button>
                        <Button
                          size="1"
                          variant="soft"
                          color={cat.isArchived ? 'green' : 'amber'}
                          disabled={isReadOnly || updateCategoryMutation.isPending}
                          onClick={() =>
                            updateCategoryMutation.mutate({
                              id: cat.id,
                              body: { isArchived: !cat.isArchived },
                            })
                          }
                        >
                          {cat.isArchived ? 'Restore' : 'Archive'}
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </SlideOver>
      ) : null}
    </div>
  )
}
