import { apiRequest } from '../../lib/api.ts'

export type InvoiceStatus = 'draft' | 'sent' | 'partially_paid' | 'paid' | 'overdue' | 'void'

export interface InvoiceItem {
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

export interface Invoice {
  id: string
  number: number
  numberPrefix: string
  customerId: string
  quotationId: string | null
  status: InvoiceStatus
  currencyCode: string
  subtotalAmount: number
  taxTotalAmount: number
  totalAmount: number
  creditedAmount: number
  paidAmount: number
  balanceDue: number
  dueDate: string
  notes: string | null
  pdfStorageKey: string | null
  sentAt: string | null
  emailedAt?: string | null
  voidedAt?: string | null
  createdAt: string
}

export interface InvoiceDetail extends Invoice {
  items: InvoiceItem[]
}

export interface InvoiceItemInput {
  catalogItemId: string
  quantity: number
  name?: string
  description?: string
}

export interface InvoiceInput {
  customerId: string
  currencyCode: string
  dueDate: string
  notes?: string
  items: InvoiceItemInput[]
}

export interface CreditNote {
  id: string
  invoiceId: string
  number: number
  currencyCode: string
  amount: number
  reason: string
  createdAt: string
}

export function listInvoices() {
  return apiRequest<Invoice[]>('/invoicing/invoices', { auth: true, org: true })
}

export function getInvoice(id: string) {
  return apiRequest<InvoiceDetail>(`/invoicing/invoices/${id}`, { auth: true, org: true })
}

export function createInvoice(input: InvoiceInput) {
  return apiRequest<InvoiceDetail>('/invoicing/invoices', {
    method: 'POST',
    body: input,
    auth: true,
    org: true,
  })
}

export function updateInvoice(id: string, input: Partial<InvoiceInput>) {
  return apiRequest<InvoiceDetail>(`/invoicing/invoices/${id}`, {
    method: 'PATCH',
    body: input,
    auth: true,
    org: true,
  })
}

export function convertQuotationToInvoice(quotationId: string, dueDate?: string) {
  return apiRequest<InvoiceDetail>(`/invoicing/invoices/from-quotation/${quotationId}`, {
    method: 'POST',
    body: dueDate ? { dueDate } : {},
    auth: true,
    org: true,
  })
}

export function issueInvoice(id: string) {
  return apiRequest<InvoiceDetail>(`/invoicing/invoices/${id}/issue`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function sendInvoice(id: string) {
  return apiRequest<InvoiceDetail>(`/invoicing/invoices/${id}/send`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function voidInvoice(id: string) {
  return apiRequest<Invoice>(`/invoicing/invoices/${id}/void`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function getInvoicePdfUrl(id: string) {
  return apiRequest<{ url: string }>(`/invoicing/invoices/${id}/pdf`, { auth: true, org: true })
}

export function listCreditNotes(invoiceId: string) {
  return apiRequest<CreditNote[]>(`/invoicing/invoices/${invoiceId}/credit-notes`, {
    auth: true,
    org: true,
  })
}

export function createCreditNote(invoiceId: string, input: { amount: number; reason: string }) {
  return apiRequest<CreditNote>(`/invoicing/invoices/${invoiceId}/credit-notes`, {
    method: 'POST',
    body: input,
    auth: true,
    org: true,
  })
}
