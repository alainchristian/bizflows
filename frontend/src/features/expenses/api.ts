import { apiRequest } from '../../lib/api.ts'

export type ExpenseStatus = 'recorded' | 'void'
export type ExpensePaymentMethod =
  | 'bank_transfer'
  | 'cash'
  | 'card'
  | 'check'
  | 'online'
  | 'other'

export interface ExpenseCategory {
  id: string
  organizationId: string
  name: string
  isArchived: boolean
  createdAt: string
  updatedAt: string
}

export interface ExpenseItem {
  id: string
  organizationId: string
  categoryId: string
  categoryName: string
  categoryArchived: boolean
  createdByUserId: string
  createdByName: string
  expenseDate: string
  description: string
  amount: number
  currencyCode: string
  supplierName: string | null
  paymentMethod: ExpensePaymentMethod | null
  reference: string | null
  status: ExpenseStatus
  voidedAt: string | null
  voidedByUserId: string | null
  voidReason: string | null
  version: number
  createdAt: string
  updatedAt: string
}

export interface ExpenseCurrencyTotal {
  currencyCode: string
  totalAmount: number
  count: number
}

export interface PaginatedExpensesResponse {
  items: ExpenseItem[]
  pagination: {
    page: number
    pageSize: number
    totalItems: number
    totalPages: number
  }
  totalsByCurrency: ExpenseCurrencyTotal[]
}

export interface ListExpensesParams {
  from?: string
  to?: string
  categoryId?: string
  currencyCode?: string
  status?: ExpenseStatus | ''
  page?: number
  pageSize?: number
}

export interface CreateExpenseInput {
  expenseDate: string
  categoryId: string
  description: string
  amount: number
  currencyCode: string
  supplierName?: string | null
  paymentMethod?: ExpensePaymentMethod | null
  reference?: string | null
}

export interface UpdateExpenseInput {
  expenseDate?: string
  categoryId?: string
  description?: string
  amount?: number
  currencyCode?: string
  supplierName?: string | null
  paymentMethod?: ExpensePaymentMethod | null
  reference?: string | null
  version?: number
}

export const EXPENSE_PAYMENT_METHOD_LABELS: Record<ExpensePaymentMethod, string> = {
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  card: 'Card',
  check: 'Check',
  online: 'Online',
  other: 'Other',
}

export function listExpenseCategories(includeArchived?: boolean) {
  const qs =
    includeArchived !== undefined ? `?includeArchived=${String(includeArchived)}` : ''
  return apiRequest<ExpenseCategory[]>(`/expenses/categories${qs}`, {
    auth: true,
    org: true,
  })
}

export function createExpenseCategory(name: string) {
  return apiRequest<ExpenseCategory>('/expenses/categories', {
    method: 'POST',
    auth: true,
    org: true,
    body: { name },
  })
}

export function updateExpenseCategory(
  id: string,
  body: { name?: string; isArchived?: boolean },
) {
  return apiRequest<ExpenseCategory>(`/expenses/categories/${id}`, {
    method: 'PATCH',
    auth: true,
    org: true,
    body,
  })
}

export function listExpenses(params: ListExpensesParams = {}) {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v))
    }
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<PaginatedExpensesResponse>(`/expenses${suffix}`, {
    auth: true,
    org: true,
  })
}

export function createExpense(body: CreateExpenseInput) {
  return apiRequest<ExpenseItem>('/expenses', {
    method: 'POST',
    auth: true,
    org: true,
    body,
  })
}

export function updateExpense(id: string, body: UpdateExpenseInput) {
  return apiRequest<ExpenseItem>(`/expenses/${id}`, {
    method: 'PATCH',
    auth: true,
    org: true,
    body,
  })
}

export function voidExpense(id: string, body: { reason: string; version?: number }) {
  return apiRequest<ExpenseItem>(`/expenses/${id}/void`, {
    method: 'POST',
    auth: true,
    org: true,
    body,
  })
}
