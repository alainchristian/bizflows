import { apiRequest } from '../../lib/api.ts'

export interface OrganizationSummary {
  id: string
  name: string
  countryCode: string
  baseCurrency: string
  role: 'owner' | 'admin' | 'member'
}

export interface OrganizationSettings {
  id: string
  organizationId: string
  dateFormat: string
  invoiceNumberPrefix: string
  invoiceNumberNext: number
  taxInclusivePricing: boolean
  logoUrl: string | null
}

export type PlanCode = 'free' | 'starter' | 'business'
export type SubscriptionState = 'trialing' | 'active' | 'free' | 'expired'

export interface CurrentOrganizationSubscription {
  state: SubscriptionState
  planCode: PlanCode
  daysLeft: number | null
  trialEndsAt: string | null
  paidUntil: string | null
  graceEndsAt: string | null
  inGracePeriod: boolean
}

export interface CurrentOrganization {
  id: string
  name: string
  countryCode: string
  baseCurrency: string
  timezone: string
  industry: string | null
  status?: 'active' | 'suspended'
  subscription?: CurrentOrganizationSubscription
  settings: OrganizationSettings
}

export interface TenantPlanPrice {
  currency: string
  monthlyPrice: number | null
}

export interface TenantPlanInfo {
  code: PlanCode
  name: string
  displayCurrency: string
  displayMonthlyPrice: number | null
  prices: TenantPlanPrice[]
  maxUsers: number | null
  maxInvoicesPerMonth: number | null
}

export interface OrganizationBillingInfo {
  planCode: PlanCode
  planName: string
  state: SubscriptionState
  daysLeft: number | null
  inGracePeriod: boolean
  trialEndsAt: string | null
  paidUntil: string | null
  graceEndsAt: string | null
  freeChosenAt: string | null
  upcomingPlanCode?: PlanCode | null
  upcomingPlanName?: string | null
  upcomingPlanStartsAt?: string | null
  isOwner: boolean
  organizationCurrency: string
  limits: { maxUsers: number | null; maxInvoicesPerMonth: number | null }
  usage: {
    users: number
    members: number
    pendingInvitations: number
    invoicesThisMonth: number
  }
  plans: TenantPlanInfo[]
}

export function createOrganization(input: {
  name: string
  countryCode: string
  baseCurrency: string
  timezone?: string
}) {
  return apiRequest<OrganizationSummary>('/organizations', {
    method: 'POST',
    body: input,
    auth: true,
  })
}

export function listMyOrganizations() {
  return apiRequest<OrganizationSummary[]>('/organizations', { auth: true })
}

export function getCanCreateOrganization() {
  return apiRequest<{ canCreate: boolean; reason: string | null }>('/organizations/can-create', {
    auth: true,
  })
}

export function getCurrentOrganization() {
  return apiRequest<CurrentOrganization>('/organizations/current', {
    auth: true,
    org: true,
  })
}

export function updateOrganizationSettings(input: {
  dateFormat?: string
  invoiceNumberPrefix?: string
  taxInclusivePricing?: boolean
  timezone?: string
}) {
  return apiRequest<OrganizationSettings>('/organizations/current/settings', {
    method: 'PATCH',
    body: input,
    auth: true,
    org: true,
  })
}

export function getCurrentOrganizationBilling() {
  return apiRequest<OrganizationBillingInfo>('/organizations/current/billing', {
    auth: true,
    org: true,
  })
}

export function chooseFreePlan() {
  return apiRequest<OrganizationBillingInfo>('/organizations/current/billing/choose-free', {
    method: 'POST',
    auth: true,
    org: true,
  })
}
