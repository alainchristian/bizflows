import { useAuthStore, type AuthUser } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1'

export const RATE_LIMIT_MESSAGE = 'Too many attempts. Please wait a minute and try again.'
export const ORGANIZATION_SUSPENDED_CODE = 'ORGANIZATION_SUSPENDED'
export const ORGANIZATION_SUSPENDED_MESSAGE =
  'This business is suspended. You can view and download, but not make changes.'
export const SUBSCRIPTION_REQUIRED_CODE = 'SUBSCRIPTION_REQUIRED'
export const SUBSCRIPTION_REQUIRED_MESSAGE =
  'Your trial or subscription has expired. You can view and download records, or switch to the Free plan.'
export const PLAN_LIMIT_REACHED_CODE = 'PLAN_LIMIT_REACHED'
const TRANSIENT_REFRESH_MESSAGE = 'Could not verify your session right now. Please try again.'

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly limit?: number
  readonly current?: number
  readonly resource?: string

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: { limit?: number; current?: number; resource?: string },
  ) {
    super(message)
    this.status = status
    this.code = code
    this.limit = details?.limit
    this.current = details?.current
    this.resource = details?.resource
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  auth?: boolean
  /** Attach the currently selected organization as X-Organization-Id. */
  org?: boolean
}

type RefreshResult =
  | { status: 'ok'; accessToken: string }
  | { status: 'rejected' }
  | { status: 'transient'; httpStatus: number; message: string }

let inflightRefresh: Promise<RefreshResult> | null = null

async function refreshAccessToken(): Promise<RefreshResult> {
  if (inflightRefresh) return inflightRefresh

  inflightRefresh = (async (): Promise<RefreshResult> => {
    const refreshToken = useAuthStore.getState().refreshToken
    if (!refreshToken) return { status: 'rejected' }

    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return { status: 'rejected' }
      }
      if (res.status === 429) {
        return { status: 'transient', httpStatus: 429, message: RATE_LIMIT_MESSAGE }
      }
      if (!res.ok) {
        return { status: 'transient', httpStatus: res.status, message: TRANSIENT_REFRESH_MESSAGE }
      }
      const data = (await res.json()) as {
        user?: AuthUser
        accessToken: string
        refreshToken: string
      }
      const existingUser = useAuthStore.getState().user
      const user = data.user ?? existingUser
      if (!user) return { status: 'rejected' }
      useAuthStore.getState().setAuth({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user,
      })
      return { status: 'ok', accessToken: data.accessToken }
    } catch {
      return { status: 'transient', httpStatus: 0, message: TRANSIENT_REFRESH_MESSAGE }
    } finally {
      inflightRefresh = null
    }
  })()

  return inflightRefresh
}

export async function apiRequest<T>(
  path: string,
  { method = 'GET', body, auth = false, org = false }: RequestOptions = {},
): Promise<T> {
  const execute = async (overrideToken?: string) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }

    if (auth) {
      const token = overrideToken ?? useAuthStore.getState().accessToken
      if (token) headers.Authorization = `Bearer ${token}`
    }

    if (org) {
      const organizationId = useOrganizationStore.getState().currentOrganizationId
      if (organizationId) headers['X-Organization-Id'] = organizationId
    }

    return fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  let response = await execute()

  if (response.status === 401 && auth) {
    const refresh = await refreshAccessToken()
    if (refresh.status === 'ok') {
      response = await execute(refresh.accessToken)
    } else if (refresh.status === 'rejected') {
      useAuthStore.getState().clearAuth()
      useOrganizationStore.getState().clearCurrentOrganizationId()
    } else {
      throw new ApiError(refresh.message, refresh.httpStatus)
    }
  }

  // Some endpoints (e.g. DELETE) return an empty body -- calling
  // .json() on that throws, so read as text first and only parse if
  // there's actually something to parse.
  const text = await response.text()
  const payload = text ? JSON.parse(text) : undefined

  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : undefined
    const message =
      response.status === 429
        ? RATE_LIMIT_MESSAGE
        : code === ORGANIZATION_SUSPENDED_CODE
          ? ORGANIZATION_SUSPENDED_MESSAGE
          : code === SUBSCRIPTION_REQUIRED_CODE
            ? SUBSCRIPTION_REQUIRED_MESSAGE
            : (payload?.message ?? response.statusText)
    throw new ApiError(message, response.status, code, {
      limit: typeof payload?.limit === 'number' ? payload.limit : undefined,
      current: typeof payload?.current === 'number' ? payload.current : undefined,
      resource: typeof payload?.resource === 'string' ? payload.resource : undefined,
    })
  }

  return payload as T
}
