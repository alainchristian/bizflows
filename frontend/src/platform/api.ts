import { usePlatformAuthStore, type PlatformUser } from './auth-store.ts'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1'
const RATE_LIMIT_MESSAGE = 'Too many attempts. Please wait a minute and try again.'

export class PlatformApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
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
  const payload = text ? (JSON.parse(text) as { message?: string | string[] }) : undefined

  if (!response.ok) {
    const rawMessage = payload?.message
    const normalized = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage
    const message =
      response.status === 429 ? RATE_LIMIT_MESSAGE : (normalized ?? response.statusText)
    throw new PlatformApiError(message, response.status)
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
