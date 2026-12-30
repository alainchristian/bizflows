import { formatMoney, getCurrencyDecimals, isValidIanaTimezone } from './intl.ts'

/**
 * Single money formatter for the Dashboard and Reports screens.
 * Delegates to the shared `formatMoney` utility so every currency uses its own
 * decimal places and the user's browser locale (no hard-coded `en-US` or `RWF`).
 */
export function formatReportMoney(minorUnits: number, currencyCode: string): string {
  return formatMoney(minorUnits, currencyCode)
}

/**
 * Formats a compact numeric value for chart Y-axis ticks (no currency suffix).
 */
export function formatReportAxisAmount(minorUnits: number, currencyCode: string): string {
  const isZeroDecimal = getCurrencyDecimals(currencyCode) === 0
  const value = minorUnits / 100
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`
  }
  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toFixed(isZeroDecimal ? 0 : 1)}k`
  }
  return isZeroDecimal ? String(Math.trunc(value)) : value.toFixed(0)
}

/**
 * Formats raw snake_case or lowercase enum values into readable sentence-case labels
 * (e.g. "partially_paid" -> "Partially paid", "bank_transfer" -> "Bank transfer", "cash" -> "Cash").
 */
export function formatReportLabel(raw: string): string {
  const cleaned = raw.replace(/_/g, ' ').trim()
  if (!cleaned) return ''
  if (cleaned.toLowerCase() === 'sent') return 'Issued'
  return `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1).toLowerCase()}`
}

/**
 * Formats an ISO timestamp or YYYY-MM-DD date string as YYYY-MM-DD in the
 * business's IANA time zone (falling back to UTC if invalid or omitted).
 */
export function formatUtcDate(
  value: string | null | undefined,
  timezone?: string | null,
): string {
  if (!value) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10)
  }
  const tz = timezone && isValidIanaTimezone(timezone) ? timezone : 'UTC'
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const year = parts.find((p) => p.type === 'year')?.value ?? '0000'
  const month = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

/**
 * Formats an ISO timestamp as YYYY-MM-DD HH:mm in the business's IANA time zone
 * (falling back to UTC if invalid or omitted).
 */
export function formatUtcDateTime(
  value: string | null | undefined,
  timezone?: string | null,
): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  const tz = timezone && isValidIanaTimezone(timezone) ? timezone : 'UTC'
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const year = parts.find((p) => p.type === 'year')?.value ?? '0000'
  const month = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '00'
  const hour = rawHour === '24' ? '00' : rawHour
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00'
  return `${year}-${month}-${day} ${hour}:${minute}`
}
