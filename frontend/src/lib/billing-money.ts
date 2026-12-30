import { formatAmountInput, formatMoney, parseAmountToMinor } from './intl.ts'

export type BillingCurrency = string

/**
 * Shared billing money formatter/parser delegating to `src/lib/intl.ts`.
 * Supports any ISO 4217 currency with <= 2 decimal places using each currency's
 * own decimal rules and the user's browser locale.
 */
export function formatBillingMoney(
  minorUnits: number | null | undefined,
  currency: BillingCurrency,
  locale?: string,
): string {
  return formatMoney(minorUnits, currency, 'Price not set', locale)
}

export function minorToBillingInput(
  minorUnits: number | null | undefined,
  currency: BillingCurrency,
  locale?: string,
): string {
  return formatAmountInput(minorUnits, currency, locale)
}

export function parseBillingInputToMinor(
  raw: string,
  currency: BillingCurrency,
  locale?: string,
): number | null {
  return parseAmountToMinor(raw, currency, { locale })
}
