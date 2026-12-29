import { apiRequest } from '../../lib/api.ts'
import type { MembershipRole } from '../team/api.ts'

export type PaymentMethod = 'bank_transfer' | 'cash' | 'card' | 'check' | 'online' | 'other'
export type PaymentStatus = 'completed' | 'refunded'

export interface Payment {
  id: string
  organizationId: string
  invoiceId: string
  customerId: string
  amount: number
  currencyCode: string
  method: PaymentMethod
  status: PaymentStatus
  provider: string
  providerReference: string | null
  paidAt: string
  notes: string | null
  refundedAt: string | null
  refundReason: string | null
  createdAt: string
}

export interface InvoicePaymentSummary {
  invoiceId: string
  totalAmount: number
  creditedAmount: number
  paidAmount: number
  remainingAmount: number
  balanceDue: number
  currencyCode: string
  payments: Payment[]
}

export interface PaymentLinkResult {
  provider: string
  url: string
  reference: string
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank transfer',
  card: 'Card',
  cash: 'Cash',
  check: 'Check',
  online: 'Online',
  other: 'Other',
}

export function canRefundPayments(role: MembershipRole | undefined): boolean {
  return role === 'owner' || role === 'admin'
}

export function listPayments() {
  return apiRequest<Payment[]>('/payments', { auth: true, org: true })
}

export function listInvoicePayments(invoiceId: string) {
  return apiRequest<InvoicePaymentSummary>(`/payments/invoice/${invoiceId}`, {
    auth: true,
    org: true,
  })
}

export function recordPayment(input: {
  invoiceId: string
  amount: number
  method: PaymentMethod
  providerReference?: string
  paidAt?: string
  notes?: string
}) {
  return apiRequest<Payment>('/payments', {
    method: 'POST',
    body: input,
    auth: true,
    org: true,
  })
}

export function refundPayment(id: string, reason: string) {
  return apiRequest<Payment>(`/payments/${id}/refund`, {
    method: 'POST',
    body: { reason },
    auth: true,
    org: true,
  })
}

export function createPaymentLink(invoiceId: string) {
  return apiRequest<PaymentLinkResult>(`/payments/invoice/${invoiceId}/link`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}
