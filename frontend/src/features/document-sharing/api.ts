import { ApiError, apiRequest, RATE_LIMIT_MESSAGE } from '../../lib/api.ts'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1'

export interface ShareLinkResponse {
  active: boolean
  url: string | null
  createdAt: string | null
}

export interface PublicActiveInvoice {
  documentType: 'invoice'
  businessName: string
  customerName: string
  documentNumber: string
  issueDate: string
  dueDate: string
  status: 'sent' | 'partially_paid' | 'paid' | 'overdue'
  totalAmount: number
  paidAmount: number
  creditedAmount: number
  balanceDue: number
  currency: string
}

export interface PublicVoidInvoice {
  documentType: 'invoice'
  businessName: string
  customerName: string
  documentNumber: string
  issueDate: string
  dueDate: string
  status: 'void'
  totalAmount: number
  currency: string
}

export interface PublicQuotation {
  documentType: 'quotation'
  businessName: string
  customerName: string
  documentNumber: string
  issueDate: string
  validUntil: string | null
  status: 'sent' | 'accepted' | 'rejected' | 'expired'
  totalAmount: number
  currency: string
  canRespond: boolean
  respondedAt: string | null
  responseOutcome: 'accepted' | 'declined' | null
}

export type PublicDocument = PublicActiveInvoice | PublicVoidInvoice | PublicQuotation

export function getInvoiceShareLink(invoiceId: string) {
  return apiRequest<ShareLinkResponse>(`/invoicing/invoices/${invoiceId}/share-link`, {
    auth: true,
    org: true,
  })
}

export function createInvoiceShareLink(invoiceId: string) {
  return apiRequest<ShareLinkResponse>(`/invoicing/invoices/${invoiceId}/share-link`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function revokeInvoiceShareLink(invoiceId: string) {
  return apiRequest<ShareLinkResponse>(`/invoicing/invoices/${invoiceId}/share-link`, {
    method: 'DELETE',
    auth: true,
    org: true,
  })
}

export function getQuotationShareLink(quotationId: string) {
  return apiRequest<ShareLinkResponse>(`/sales/quotations/${quotationId}/share-link`, {
    auth: true,
    org: true,
  })
}

export function createQuotationShareLink(quotationId: string) {
  return apiRequest<ShareLinkResponse>(`/sales/quotations/${quotationId}/share-link`, {
    method: 'POST',
    auth: true,
    org: true,
  })
}

export function revokeQuotationShareLink(quotationId: string) {
  return apiRequest<ShareLinkResponse>(`/sales/quotations/${quotationId}/share-link`, {
    method: 'DELETE',
    auth: true,
    org: true,
  })
}

/**
 * Public document fetch — deliberately bypasses `apiRequest` so it NEVER sends
 * any stored login token (`Authorization`) or `X-Organization-Id` header, even
 * when opened by a signed-in user.
 */
export async function getPublicDocument(token: string): Promise<PublicDocument> {
  const response = await fetch(`${API_URL}/public/documents/${encodeURIComponent(token)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })

  const text = await response.text()
  let payload: Record<string, unknown> | undefined
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : undefined
  } catch {
    payload = undefined
  }

  if (!response.ok) {
    const message =
      response.status === 429
        ? RATE_LIMIT_MESSAGE
        : typeof payload?.message === 'string'
          ? payload.message
          : response.statusText || 'Document not found'
    throw new ApiError(message, response.status)
  }

  return payload as unknown as PublicDocument
}

function parseFilename(header: string | null, fallback: string): string {
  if (!header) return fallback
  const match = /filename="([^"]+)"/i.exec(header) ?? /filename=([^\s;]+)/i.exec(header)
  return match?.[1]?.trim() || fallback
}

/**
 * Public PDF download — streams directly from the public API endpoint without
 * sending any stored login token or `X-Organization-Id` header.
 */
export async function downloadPublicDocumentPdf(
  token: string,
  fallbackFilename: string,
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${API_URL}/public/documents/${encodeURIComponent(token)}/pdf`, {
    method: 'GET',
  })

  if (!response.ok) {
    const message =
      response.status === 429
        ? RATE_LIMIT_MESSAGE
        : response.status === 404
          ? 'Document not found'
          : response.statusText || 'Could not download PDF'
    throw new ApiError(message, response.status)
  }

  const blob = await response.blob()
  const filename = parseFilename(response.headers.get('Content-Disposition'), fallbackFilename)
  return { blob, filename }
}

async function postPublicQuotationResponse(
  token: string,
  action: 'accept' | 'decline',
  body: { responderName: string; reason?: string },
): Promise<PublicQuotation> {
  const response = await fetch(
    `${API_URL}/public/documents/${encodeURIComponent(token)}/${action}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
    },
  )

  const text = await response.text()
  let payload: Record<string, unknown> | undefined
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : undefined
  } catch {
    payload = undefined
  }

  if (!response.ok) {
    const rawMsg = payload?.message
    const parsedMessage = Array.isArray(rawMsg)
      ? rawMsg.join('; ')
      : typeof rawMsg === 'string'
        ? rawMsg
        : response.statusText || 'Could not submit response'
    const message = response.status === 429 ? RATE_LIMIT_MESSAGE : parsedMessage
    throw new ApiError(message, response.status)
  }

  return payload as unknown as PublicQuotation
}

export function acceptPublicQuotation(token: string, responderName: string) {
  return postPublicQuotationResponse(token, 'accept', { responderName })
}

export function declinePublicQuotation(token: string, responderName: string, reason?: string) {
  return postPublicQuotationResponse(token, 'decline', {
    responderName,
    ...(reason && reason.trim().length > 0 ? { reason } : {}),
  })
}
