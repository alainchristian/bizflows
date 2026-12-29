/**
 * Single money formatter for the Dashboard and Reports screens.
 *
 * BizFlow stores money as integer hundredths for EVERY currency, RWF included
 * (e.g. 10,000 RWF = 1_000_000; $25.50 USD = 2_550).
 *
 * Rules:
 * - Uses exact integer arithmetic so values are never rounded away.
 * - Thousands separators and currency code are always shown.
 * - RWF: no decimals for whole francs; shows 2 decimals when a non-zero
 *   fractional part exists (e.g. 10050 -> "100.50 RWF").
 * - Other currencies: always 2 decimals (e.g. 2550 -> "25.50 USD").
 */
export function formatReportMoney(minorUnits: number, currencyCode: string): string {
  const normalizedCurrency = currencyCode.trim().toUpperCase() || 'USD'
  const isNegative = minorUnits < 0
  const absMinor = Math.abs(Math.trunc(minorUnits))

  const whole = Math.floor(absMinor / 100)
  const frac = absMinor % 100

  const wholeFormatted = whole.toLocaleString('en-US')
  const sign = isNegative && absMinor > 0 ? '-' : ''

  if (normalizedCurrency === 'RWF') {
    if (frac === 0) {
      return `${sign}${wholeFormatted} RWF`
    }
    return `${sign}${wholeFormatted}.${String(frac).padStart(2, '0')} RWF`
  }

  return `${sign}${wholeFormatted}.${String(frac).padStart(2, '0')} ${normalizedCurrency}`
}

/**
 * Formats a compact numeric value for chart Y-axis ticks (no currency suffix).
 */
export function formatReportAxisAmount(minorUnits: number, currencyCode: string): string {
  const isRwf = currencyCode.trim().toUpperCase() === 'RWF'
  const value = minorUnits / 100
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`
  }
  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toFixed(isRwf ? 0 : 1)}k`
  }
  return isRwf ? String(Math.trunc(value)) : value.toFixed(0)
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
 * Formats an ISO timestamp or YYYY-MM-DD string as a UTC YYYY-MM-DD date.
 */
export function formatUtcDate(value: string | null | undefined): string {
  if (!value) return '—'
  return value.slice(0, 10)
}
