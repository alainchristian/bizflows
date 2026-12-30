import { formatDateInBusinessTimezone, formatMoney, getCurrencyDecimals } from './intl.ts'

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
  return `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1).toLowerCase()}`
}

/**
 * Formats an ISO timestamp or YYYY-MM-DD string in the business's time zone
 * (or UTC YYYY-MM-DD when no timezone is supplied).
 */
export function formatUtcDate(
  value: string | null | undefined,
  timezone?: string | null,
): string {
  if (!value) return '—'
  if (timezone) {
    return formatDateInBusinessTimezone(value, timezone)
  }
  return value.slice(0, 10)
}
