import { usePlatformAuthStore, type PlatformUser } from './auth-store.ts'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1'
const RATE_LIMIT_MESSAGE = 'Too many attempts. Please wait a minute and try again.'

export class PlatformApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly currentPlan?: string
  readonly paidUntil?: string

  constructor(
    message: string,
    status: number,
    details?: { code?: string; currentPlan?: string; paidUntil?: string },
  ) {
    super(message)
    this.status = status
    this.code = details?.code
    this.currentPlan = details?.currentPlan
    this.paidUntil = details?.paidUntil
  }
}

interface PlatformRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  auth?: boolean
}

export async function platformApiRequest<T>(
  path: string,
  { method = 'GET', body, auth = true }: PlatformRequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }

  if (auth) {
    const token = usePlatformAuthStore.getState().accessToken
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (response.status === 401 && auth) {
    usePlatformAuthStore.getState().clearAuth()
  }

  const text = await response.text()
  const payload = text
    ? (JSON.parse(text) as {
        message?: string | string[]
        code?: string
        currentPlan?: string
        paidUntil?: string
      })
    : undefined

  if (!response.ok) {
    const rawMessage = payload?.message
    const normalized = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage
    const message =
      response.status === 429 ? RATE_LIMIT_MESSAGE : (normalized ?? response.statusText)
    throw new PlatformApiError(message, response.status, {
      code: payload?.code,
      currentPlan: payload?.currentPlan,
      paidUntil: payload?.paidUntil,
    })
  }

  return payload as T
}

export interface PlatformLoginResponse {
  accessToken: string
  user: PlatformUser
}

export interface PlatformAuditLogItem {
  id: string
  actorPlatformUserId: string | null
  action: string
  entityType: string
  entityId: string | null
  metadata: Record<string, unknown> | null
  ip: string | null
  createdAt: string
}

export interface PlatformAuditLogsResponse {
  data: PlatformAuditLogItem[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
}

export function platformLogin(input: { email: string; password: string }) {
  return platformApiRequest<PlatformLoginResponse>('/platform/auth/login', {
    method: 'POST',
    body: input,
    auth: false,
  })
}

export function getPlatformMe() {
  return platformApiRequest<PlatformUser>('/platform/auth/me', {
    method: 'GET',
    auth: true,
  })
}

export function listPlatformAuditLogs(params: { page?: number; pageSize?: number } = {}) {
  const search = new URLSearchParams()
  if (params.page !== undefined) search.set('page', String(params.page))
  if (params.pageSize !== undefined) search.set('pageSize', String(params.pageSize))
  const qs = search.toString()
  return platformApiRequest<PlatformAuditLogsResponse>(
    `/platform/audit-logs${qs ? `?${qs}` : ''}`,
    {
      method: 'GET',
      auth: true,
    },
  )
}

export type OrganizationStatusValue = 'active' | 'suspended'
export type PlatformPlanCode = 'free' | 'starter' | 'business'
export type PlatformSubscriptionState = 'trialing' | 'active' | 'free' | 'expired'
export type SubscriptionPaymentMethod = 'card' | 'mobile_money' | 'bank_transfer' | 'cash' | 'other'

export interface PlatformPlanPrice {
  currency: string
  monthlyPrice: number | null
}

export interface PlatformPlanItem {
  code: PlatformPlanCode
  name: string
  prices: PlatformPlanPrice[]
  maxUsers: number | null
  maxInvoicesPerMonth: number | null
  updatedAt: string
}

export interface PlatformSubscriptionPaymentItem {
  id: string
  organizationId: string
  planCode: PlatformPlanCode
  currency: string
  amount: number
  months: number
  method: SubscriptionPaymentMethod
  reference: string
  periodStart: string
  periodEnd: string
  recordedByPlatformUserId: string
  recordedAt: string
  cancelledAt: string | null
  cancelledByPlatformUserId: string | null
  cancellationReason: string | null
}

export interface PlatformOrganizationItem {
  id: string
  name: string
  countryCode: string
  baseCurrency: string
  timezone: string
  industry: string | null
  createdAt: string
  status: OrganizationStatusValue
  memberCount: number
  ownerName: string | null
  ownerEmail: string | null
  planCode: PlatformPlanCode
  subscriptionState: PlatformSubscriptionState
  trialEndsAt: string | null
  paidUntil: string | null
}

export interface PlatformOrganizationMember {
  userId: string
  fullName: string
  email: string
  role: string
  createdAt: string
}

export interface PlatformOrganizationDetail extends PlatformOrganizationItem {
  suspendedReason: string | null
  suspendedAt: string | null
  members: PlatformOrganizationMember[]
  subscriptionPayments: PlatformSubscriptionPaymentItem[]
}

export interface PlatformOrganizationsResponse {
  data: PlatformOrganizationItem[]
  pagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
  summary: {
    totalOrganizations: number
    suspendedOrganizations: number
  }
}

export function listPlatformOrganizations(
  params: {
    page?: number
    pageSize?: number
    search?: string
    status?: OrganizationStatusValue
  } = {},
) {
  const qs = new URLSearchParams()
  if (params.page !== undefined) qs.set('page', String(params.page))
  if (params.pageSize !== undefined) qs.set('pageSize', String(params.pageSize))
  if (params.search && params.search.trim().length > 0) qs.set('search', params.search.trim())
  if (params.status) qs.set('status', params.status)
  const query = qs.toString()
  return platformApiRequest<PlatformOrganizationsResponse>(
    `/platform/organizations${query ? `?${query}` : ''}`,
    {
      method: 'GET',
      auth: true,
    },
  )
}

export function getPlatformOrganization(id: string) {
  return platformApiRequest<PlatformOrganizationDetail>(`/platform/organizations/${id}`, {
    method: 'GET',
    auth: true,
  })
}

export function suspendPlatformOrganization(id: string, reason: string) {
  return platformApiRequest<PlatformOrganizationDetail>(
    `/platform/organizations/${id}/suspend`,
    {
      method: 'POST',
      body: { reason },
      auth: true,
    },
  )
}

export function reactivatePlatformOrganization(id: string) {
  return platformApiRequest<PlatformOrganizationDetail>(
    `/platform/organizations/${id}/reactivate`,
    {
      method: 'POST',
      auth: true,
    },
  )
}

export function listPlatformPlans() {
  return platformApiRequest<PlatformPlanItem[]>('/platform/plans', {
    method: 'GET',
    auth: true,
  })
}

export function updatePlatformPlan(
  code: PlatformPlanCode,
  body: {
    name?: string
    prices?: PlatformPlanPrice[]
    maxUsers?: number | null
    maxInvoicesPerMonth?: number | null
  },
) {
  return platformApiRequest<PlatformPlanItem>(`/platform/plans/${code}`, {
    method: 'PATCH',
    body,
    auth: true,
  })
}

export function recordPlatformSubscriptionPayment(
  organizationId: string,
  body: {
    planCode: 'starter' | 'business'
    currency: string
    months: number
    method: SubscriptionPaymentMethod
    reference: string
    amount: number
  },
) {
  return platformApiRequest<{
    payment: PlatformSubscriptionPaymentItem
    organization: PlatformOrganizationDetail
  }>(`/platform/organizations/${organizationId}/payments`, {
    method: 'POST',
    body,
    auth: true,
  })
}

export function cancelPlatformSubscriptionPayment(
  organizationId: string,
  paymentId: string,
  reason: string,
) {
  return platformApiRequest<{
    payment: PlatformSubscriptionPaymentItem
    organization: PlatformOrganizationDetail
  }>(`/platform/organizations/${organizationId}/payments/${paymentId}/cancel`, {
    method: 'POST',
    body: { reason },
    auth: true,
  })
}

export interface PlatformOverviewRevenueMonth {
  month: string
  totalsByCurrency: Record<string, { amount: number; paymentCount: number }>
}

export interface PlatformOverviewExpiringBusiness {
  organizationId: string
  organizationName: string
  status: OrganizationStatusValue
  subscriptionState: PlatformSubscriptionState
  planCode: PlatformPlanCode
  endingKind: 'trial' | 'paid'
  endsAt: string
}

export interface PlatformOverviewResponse {
  businesses: {
    total: number
    suspended: number
    bySubscriptionState: Record<PlatformSubscriptionState, number>
    byPlan: Record<PlatformPlanCode, number>
  }
  revenueLast12MonthsUtc: {
    currencies: string[]
    months: PlatformOverviewRevenueMonth[]
  }
  expiringNext14Days: PlatformOverviewExpiringBusiness[]
}

export function getPlatformOverview() {
  return platformApiRequest<PlatformOverviewResponse>('/platform/overview', {
    method: 'GET',
    auth: true,
  })
}
