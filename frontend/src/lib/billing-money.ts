export type BillingCurrency = 'RWF' | 'USD'

/**
 * BizFlow stores money as integer hundredths for EVERY currency, RWF included
 * (e.g. 10,000 RWF = 1_000_000; $25.50 USD = 2_550).
 *
 * On billing screens:
 * - RWF is entered and displayed as whole francs (no decimals).
 * - USD is entered and displayed with two decimals.
 */
export function formatBillingMoney(
  minorUnits: number | null | undefined,
  currency: BillingCurrency,
): string {
  if (minorUnits === null || minorUnits === undefined) {
    return 'Price not set'
  }
  const major = minorUnits / 100
  if (currency === 'RWF') {
    const whole = Math.round(major)
    return `${whole.toLocaleString('en-US')} RWF`
  }
  return `$${major.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function minorToBillingInput(
  minorUnits: number | null | undefined,
  currency: BillingCurrency,
): string {
  if (minorUnits === null || minorUnits === undefined) {
    return ''
  }
  if (currency === 'RWF') {
    return String(Math.round(minorUnits / 100))
  }
  return (minorUnits / 100).toFixed(2)
}

/**
 * Parses a user-entered price/amount string into integer minor units (hundredths).
 * Returns `null` if the string is empty/whitespace (meaning "not set" for plan prices).
 * Throws an Error with a clear validation message if the input is malformed.
 */
export function parseBillingInputToMinor(
  raw: string,
  currency: BillingCurrency,
): number | null {
  const trimmed = raw.trim().replace(/,/g, '')
  if (trimmed === '') {
    return null
  }

  if (currency === 'RWF') {
    if (!/^\d+$/.test(trimmed)) {
      throw new Error('RWF amounts must be a whole number of francs.')
    }
    const francs = Number(trimmed)
    if (!Number.isSafeInteger(francs) || francs * 100 > 1_000_000_000) {
      throw new Error('RWF amount is out of range.')
    }
    return francs * 100
  }

  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error('USD amounts must be a non-negative number with up to two decimals.')
  }
  const [dollarsPart, centsPart = ''] = trimmed.split('.')
  const cents = Number(dollarsPart) * 100 + Number(centsPart.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents) || cents > 1_000_000_000) {
    throw new Error('USD amount is out of range.')
  }
  return cents
}
