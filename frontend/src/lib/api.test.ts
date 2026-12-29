import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../stores/auth-store.ts'
import { useOrganizationStore } from '../stores/organization-store.ts'
import { ApiError, apiRequest, RATE_LIMIT_MESSAGE } from './api.ts'

describe('apiRequest refresh and 429 handling (R2)', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
    useAuthStore.setState({
      accessToken: 'expired-access-token',
      refreshToken: 'valid-refresh-token',
      user: { id: 'user-1', email: 'jane@example.com', fullName: 'Jane Doe' },
    })
    useOrganizationStore.setState({ currentOrganizationId: 'org-1' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the user signed in and throws a retry message when /auth/refresh returns 429', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'ThrottlerException: Too Many Requests' }), {
          status: 429,
        }),
      )

    await expect(apiRequest('/auth/me', { auth: true })).rejects.toMatchObject({
      status: 429,
      message: RATE_LIMIT_MESSAGE,
    })

    expect(useAuthStore.getState().accessToken).toBe('expired-access-token')
    expect(useAuthStore.getState().refreshToken).toBe('valid-refresh-token')
    expect(useAuthStore.getState().user?.id).toBe('user-1')
    expect(useOrganizationStore.getState().currentOrganizationId).toBe('org-1')
  })

  it('keeps the user signed in when /auth/refresh fails with 5xx or a network error', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Server error' }), { status: 503 }))

    await expect(apiRequest('/auth/me', { auth: true })).rejects.toBeInstanceOf(ApiError)
    expect(useAuthStore.getState().accessToken).toBe('expired-access-token')
    expect(useOrganizationStore.getState().currentOrganizationId).toBe('org-1')

    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(apiRequest('/auth/me', { auth: true })).rejects.toBeInstanceOf(ApiError)
    expect(useAuthStore.getState().accessToken).toBe('expired-access-token')
  })

  it('clears the session when /auth/refresh is refused with 401', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Invalid or expired refresh token' }), {
          status: 401,
        }),
      )

    await expect(apiRequest('/auth/me', { auth: true })).rejects.toMatchObject({ status: 401 })

    expect(useAuthStore.getState().accessToken).toBeNull()
    expect(useAuthStore.getState().refreshToken).toBeNull()
    expect(useAuthStore.getState().user).toBeNull()
    expect(useOrganizationStore.getState().currentOrganizationId).toBeNull()
  })

  it('normalizes direct 429 responses to the user-friendly rate-limit message', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'ThrottlerException: Too Many Requests' }), {
        status: 429,
      }),
    )

    await expect(
      apiRequest('/auth/login', {
        method: 'POST',
        body: { email: 'jane@example.com', password: 'wrong' },
      }),
    ).rejects.toMatchObject({
      status: 429,
      message: RATE_LIMIT_MESSAGE,
    })
  })

  it('preserves PLAN_LIMIT_REACHED limit, current, and Plan & billing message', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: 'PLAN_LIMIT_REACHED',
          resource: 'invoices',
          limit: 10,
          current: 10,
          message:
            'Your current plan allows up to 10 invoices per month (currently 10). Upgrade your plan on the Plan & billing page.',
        }),
        { status: 403 },
      ),
    )

    await expect(
      apiRequest('/invoicing/invoices', { method: 'POST', body: {}, auth: true, org: true }),
    ).rejects.toMatchObject({
      status: 403,
      code: 'PLAN_LIMIT_REACHED',
      resource: 'invoices',
      limit: 10,
      current: 10,
      message: expect.stringMatching(/Plan & billing/i),
    })
  })
})
