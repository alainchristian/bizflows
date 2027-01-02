import { apiRequest } from '../../lib/api.ts'

export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired'

export interface QuotationItem {
  id: string
  catalogItemId: string
  position: number
  name: string
  description: string | null
  quantity: number
  unitPriceAmount: number
  lineAmount: number
  taxRuleId: string | null
  taxRuleName: string | null
  taxRateBasisPoints: number
  taxIsInclusive: boolean
  lineTaxableAmount: number
  lineTaxAmount: number
  lineTotalAmount: number
}

export interface Quotation {
  id: string
  number: number
  customerId: string
  status: QuotationStatus
  currencyCode: string
  subtotalAmount: number
  taxTotalAmount: number
  totalAmount: number
  validUntil: string | null
  notes: string | null
  pdfStorageKey: string | null
  sentAt: string | null
  emailedAt?: string | null
  respondedAt: string | null
  responseSource?: 'staff' | 'share_link' | null
  responderName?: string | null
  responseReason?: string | null
  createdAt: string
}

export interface QuotationDetail extends Quotation {
  items: QuotationItem[]
}

export interface QuotationItemInput {
  catalogItemId: string
  quantity: number
  name?: string
  description?: string
}

export interface QuotationInput {
  customerId: string
  currencyCode: string
  validUntil?: string
  notes?: string
  items: QuotationItemInput[]
}

export function listQuotations() {
  return apiRequest<Quotation[]>('/sales/quotations', { auth: true, org: true })
}

export function getQuotation(id: string) {
  return apiRequest<QuotationDetail>(`/sales/quotations/${id}`, { auth: true, org: true })
}

export function createQuotation(input: QuotationInput) {
  return apiRequest<QuotationDetail>('/sales/quotations', {
    method: 'POST',
    body: input,
    auth: true,
    org: true,
  })
}

export function updateQuotation(id: string, input: Partial<QuotationInput>) {
  return apiRequest<QuotationDetail>(`/sales/quotations/${id}`, {
    method: 'PATCH',
    body: input,
    auth: true,
    org: true,
  })
}

export function issueQuotation(id: string) {
  return apiRequest<QuotationDetail>(`/sales/quotations/${id}/issue`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function sendQuotation(id: string) {
  return apiRequest<QuotationDetail>(`/sales/quotations/${id}/send`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function acceptQuotation(id: string) {
  return apiRequest<Quotation>(`/sales/quotations/${id}/accept`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function rejectQuotation(id: string) {
  return apiRequest<Quotation>(`/sales/quotations/${id}/reject`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function expireQuotation(id: string) {
  return apiRequest<Quotation>(`/sales/quotations/${id}/expire`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export interface UnseenCustomerAnswerItem {
  quotationId: string
  quotationNumber: string
  customerName: string
  outcome: 'accepted' | 'declined'
  responderName: string | null
  reason: string | null
  respondedAt: string
  totalAmount: number
  currencyCode: string
}

export interface UnseenCustomerAnswersResponse {
  totalCount: number
  canMarkSeen: boolean
  items: UnseenCustomerAnswerItem[]
}

export function getQuotationPdfUrl(id: string) {
  return apiRequest<{ url: string }>(`/sales/quotations/${id}/pdf`, { auth: true, org: true })
}

export function listUnseenQuotationAnswers() {
  return apiRequest<UnseenCustomerAnswersResponse>('/sales/quotations/unseen-answers', {
    auth: true,
    org: true,
  })
}

export function markQuotationResponseSeen(quotationId: string) {
  return apiRequest<{ quotationId: string; seenAt: string; seenByUserId: string | null }>(
    `/sales/quotations/${quotationId}/mark-response-seen`,
    {
      method: 'POST',
      auth: true,
      org: true,
    },
  )
}

export function markAllQuotationResponsesSeen(upToQuotationId: string) {
  return apiRequest<{ markedCount: number }>('/sales/quotations/unseen-answers/mark-all-seen', {
    method: 'POST',
    body: { upToQuotationId },
    auth: true,
    org: true,
  })
}
