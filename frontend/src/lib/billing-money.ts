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
): string {
  return formatMoney(minorUnits, currency, 'Price not set')
}

export function minorToBillingInput(
  minorUnits: number | null | undefined,
  currency: BillingCurrency,
): string {
  return formatAmountInput(minorUnits, currency)
}

export function parseBillingInputToMinor(
  raw: string,
  currency: BillingCurrency,
): number | null {
  return parseAmountToMinor(raw, currency)
}
