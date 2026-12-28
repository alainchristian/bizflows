import { useAuthStore, type AuthUser } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1'

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  auth?: boolean
  /** Attach the currently selected organization as X-Organization-Id. */
  org?: boolean
}

let inflightRefresh: Promise<string | null> | null = null

async function refreshAccessToken(): Promise<string | null> {
  if (inflightRefresh) return inflightRefresh

  inflightRefresh = (async () => {
    const refreshToken = useAuthStore.getState().refreshToken
    if (!refreshToken) return null

    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
      if (!res.ok) return null
      const data = (await res.json()) as {
        user?: AuthUser
        accessToken: string
        refreshToken: string
      }
      const existingUser = useAuthStore.getState().user
      const user = data.user ?? existingUser
      if (!user) return null
      useAuthStore.getState().setAuth({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user,
      })
      return data.accessToken
    } catch {
      return null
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
    const newToken = await refreshAccessToken()
    if (newToken) {
      response = await execute(newToken)
    } else {
      useAuthStore.getState().clearAuth()
      useOrganizationStore.getState().clearCurrentOrganizationId()
    }
  }

  // Some endpoints (e.g. DELETE) return an empty body -- calling
  // .json() on that throws, so read as text first and only parse if
  // there's actually something to parse.
  const text = await response.text()
  const payload = text ? JSON.parse(text) : undefined

  if (!response.ok) {
    throw new ApiError(payload?.message ?? response.statusText, response.status)
  }

  return payload as T
}
