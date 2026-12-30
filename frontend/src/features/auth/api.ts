import { apiRequest } from '../../lib/api.ts'
import type { AuthUser } from '../../stores/auth-store.ts'

export interface AuthResponse {
  user: AuthUser
  accessToken: string
  refreshToken: string
}

export function registerRequest(input: {
  email: string
  password: string
  fullName: string
}) {
  return apiRequest<AuthResponse>('/auth/register', { method: 'POST', body: input })
}

export function loginRequest(input: { email: string; password: string }) {
  return apiRequest<AuthResponse>('/auth/login', { method: 'POST', body: input })
}

export function meRequest() {
  return apiRequest<AuthUser>('/auth/me', { auth: true })
}

export function forgotPasswordRequest(input: { email: string }) {
  return apiRequest<{ message: string }>('/auth/forgot-password', {
    method: 'POST',
    body: input,
  })
}

export function resetPasswordRequest(input: { token: string; password: string }) {
  return apiRequest<{ message: string }>('/auth/reset-password', {
    method: 'POST',
    body: input,
  })
}

export function verifyEmailRequest(input: { token: string }) {
  return apiRequest<{ message: string }>('/auth/verify-email', {
    method: 'POST',
    body: input,
  })
}

export function resendVerificationRequest() {
  return apiRequest<{ message: string }>('/auth/resend-verification', {
    method: 'POST',
    auth: true,
  })
}
