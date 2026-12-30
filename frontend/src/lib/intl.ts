/**
 * Single frontend reference module for:
 * - ISO 3166-1 alpha-2 countries (names via Intl.DisplayNames)
 * - ISO 4217 currencies with <= 2 decimal places (names & decimals via Intl)
 * - Shared money formatting and parsing (respecting currency decimals & browser locale)
 * - IANA time zones (list via Intl.supportedValuesOf + browser suggestion)
 * - Date/time formatting in a business time zone for the user's browser locale
 */

const NON_COUNTRY_REGION_CODES = new Set([
  'AC', 'AN', 'BU', 'CP', 'CQ', 'CS', 'DD', 'DG', 'DY', 'EA', 'EU', 'EZ',
  'FX', 'HV', 'IC', 'NH', 'NT', 'QO', 'RH', 'SU', 'TA', 'TP', 'UK', 'UN',
  'VD', 'XA', 'XB', 'XK', 'YD', 'YU', 'ZR', 'ZZ',
])

const EXCLUDED_OBSOLETE_OR_NON_COUNTRY_CURRENCIES = new Set([
  'CUC',
  'HRK',
  'SLL',
  'XDR',
  'XSU',
  'ZWL',
])

export interface CountryOption {
  code: string
  label: string
}

export interface CurrencyOption {
  code: string
  label: string
  decimals: number
}

const currencyDecimalsCache = new Map<string, number>()

export function getCurrencyDecimals(currencyCode: string): number {
  const code = currencyCode.trim().toUpperCase()
  if (!code) return 2
  const cached = currencyDecimalsCache.get(code)
  if (cached !== undefined) return cached
  try {
    const resolved = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
    }).resolvedOptions()
    const digits = resolved.maximumFractionDigits ?? 2
    currencyDecimalsCache.set(code, digits)
    return digits
  } catch {
    return 2
  }
}

function buildCountryOptions(): CountryOption[] {
  const dn = new Intl.DisplayNames(undefined, { type: 'region', fallback: 'none' })
  const enDn = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
  const options: CountryOption[] = []
  for (let a = 65; a <= 90; a += 1) {
    for (let b = 65; b <= 90; b += 1) {
      const code = String.fromCharCode(a, b)
      if (!NON_COUNTRY_REGION_CODES.has(code) && enDn.of(code)) {
        options.push({ code, label: dn.of(code) ?? enDn.of(code) ?? code })
      }
    }
  }
  return options.sort((a, b) => a.label.localeCompare(b.label))
}

function buildCurrencyOptions(): CurrencyOption[] {
  const dn = new Intl.DisplayNames(undefined, { type: 'currency', fallback: 'none' })
  const enDn = new Intl.DisplayNames(['en'], { type: 'currency', fallback: 'none' })
  const supported = Intl.supportedValuesOf('currency')
  const options: CurrencyOption[] = []
  for (const code of supported) {
    if (EXCLUDED_OBSOLETE_OR_NON_COUNTRY_CURRENCIES.has(code)) continue
    const decimals = getCurrencyDecimals(code)
    if (decimals > 2) continue
    const name = dn.of(code) ?? enDn.of(code) ?? code
    options.push({ code, label: `${code} - ${name}`, decimals })
  }
  return options.sort((a, b) => a.code.localeCompare(b.code))
}

export const COUNTRY_OPTIONS: readonly CountryOption[] = buildCountryOptions()
export const COUNTRY_CODE_SET: ReadonlySet<string> = new Set(COUNTRY_OPTIONS.map((c) => c.code))

export const CURRENCY_OPTIONS: readonly CurrencyOption[] = buildCurrencyOptions()
export const CURRENCY_CODE_SET: ReadonlySet<string> = new Set(CURRENCY_OPTIONS.map((c) => c.code))

export function isValidCountryCode(code: string): boolean {
  return COUNTRY_CODE_SET.has(code)
}

export function isSupportedCurrencyCode(code: string): boolean {
  return CURRENCY_CODE_SET.has(code)
}

const MODERN_IANA_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Yangon',
  'Europe/Kyiv',
] as const

export const TIMEZONE_OPTIONS: readonly string[] = Array.from(
  new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), ...MODERN_IANA_TIMEZONES]),
).sort()

const CANONICAL_IANA_TIMEZONE_MAP: ReadonlyMap<string, string> = new Map(
  TIMEZONE_OPTIONS.map((tz) => [tz.toLowerCase(), tz]),
)

const FIXED_OFFSET_TIMEZONE_PATTERN = /^[+-]\d|^(?:GMT|UTC)[+-]/i

export function canonicalizeIanaTimezone(tz: string): string | null {
  const trimmed = tz.trim()
  if (!trimmed || FIXED_OFFSET_TIMEZONE_PATTERN.test(trimmed)) return null
  const known = CANONICAL_IANA_TIMEZONE_MAP.get(trimmed.toLowerCase())
  if (known) return known
  try {
    const resolved = new Intl.DateTimeFormat('en', { timeZone: trimmed }).resolvedOptions()
      .timeZone
    if (!resolved || FIXED_OFFSET_TIMEZONE_PATTERN.test(resolved)) return null
    return resolved
  } catch {
    return null
  }
}

export function getBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (tz) {
      const canonical = canonicalizeIanaTimezone(tz)
      if (canonical) return canonical
    }
  } catch {
    // ignore
  }
  return 'UTC'
}

export function isValidIanaTimezone(tz: string): boolean {
  return canonicalizeIanaTimezone(tz) !== null
}

export interface LocaleNumberSeparators {
  decimal: string
  group: string
  primaryGroupSize: number
  secondaryGroupSize: number
}

export function getLocaleNumberSeparators(locale?: string): LocaleNumberSeparators {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.89)
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.'
  const group = parts.find((p) => p.type === 'group')?.value ?? ','
  const intLengths = parts.filter((p) => p.type === 'integer').map((p) => p.value.length)
  const primaryGroupSize = intLengths.length >= 1 ? intLengths[intLengths.length - 1] : 3
  const secondaryGroupSize =
    intLengths.length >= 2 ? intLengths[intLengths.length - 2] : primaryGroupSize
  return { decimal, group, primaryGroupSize, secondaryGroupSize }
}

/**
 * Formats an integer hundredths amount using the currency's own decimal places
 * and the user's browser locale (never hardcoded `en-US`).
 */
export function formatMoney(
  minorUnits: number | null | undefined,
  currencyCode: string,
  emptyLabel = '—',
  locale?: string,
): string {
  if (minorUnits === null || minorUnits === undefined) {
    return emptyLabel
  }
  const code = currencyCode.trim().toUpperCase()
  const decimals = getCurrencyDecimals(code)
  const isNegative = minorUnits < 0
  const absMinor = Math.abs(Math.trunc(minorUnits))
  const whole = Math.floor(absMinor / 100)
  const frac = absMinor % 100
  const sign = isNegative && absMinor > 0 ? '-' : ''

  if (decimals === 0 && frac === 0) {
    const formattedWhole = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 0,
    }).format(whole)
    return code ? `${sign}${formattedWhole} ${code}` : `${sign}${formattedWhole}`
  }

  const major = absMinor / 100
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(major)
  return code ? `${sign}${formatted} ${code}` : `${sign}${formatted}`
}

/**
 * Formats an integer hundredths amount as an editable input value using the
 * active locale's decimal separator (no grouping separators, respecting the
 * currency's own decimal places).
 */
export function formatAmountInput(
  minorUnits: number | null | undefined,
  currencyCode: string,
  locale?: string,
): string {
  if (minorUnits === null || minorUnits === undefined) {
    return ''
  }
  const decimals = getCurrencyDecimals(currencyCode)
  const absMinor = Math.abs(Math.trunc(minorUnits))
  const frac = absMinor % 100
  if (decimals === 0 && frac === 0) {
    return String(Math.trunc(minorUnits / 100))
  }
  const { decimal } = getLocaleNumberSeparators(locale)
  const fixed = (minorUnits / 100).toFixed(2)
  return decimal === '.' ? fixed : fixed.replace('.', decimal)
}

const MAX_SAFE_HUNDREDTHS = 90_000_000_000_000_00 // 900 trillion major units (fits JS safe int & PG bigint)

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isValidGroupedIntegerChunks(
  chunks: string[],
  primaryGroupSize: number,
  secondaryGroupSize: number,
): boolean {
  if (chunks.length < 2) return false
  if (!chunks.every((c) => /^\d+$/.test(c))) return false

  const last = chunks[chunks.length - 1]
  const middle = chunks.slice(1, -1)
  const first = chunks[0]

  const matchesLocaleGrouping =
    last.length === primaryGroupSize &&
    middle.every((c) => c.length === secondaryGroupSize) &&
    first.length >= 1 &&
    first.length <= secondaryGroupSize

  const matchesStandard3Grouping =
    last.length === 3 &&
    middle.every((c) => c.length === 3) &&
    first.length >= 1 &&
    first.length <= 3

  return matchesLocaleGrouping || matchesStandard3Grouping
}

/**
 * Parses a localized non-negative decimal string strictly using the active
 * locale's decimal and group separators. Never silently deletes separators.
 *
 * Locale accommodations (without introducing ambiguity):
 * - When the locale's decimal mark is `٫` (e.g. `ar-EG`, `fa-IR`), `.` is also
 *   accepted as the decimal mark (their group separator is `٬`, never `.`).
 * - When the locale's group separator is an apostrophe (`'` or `’`, e.g. `de-CH`),
 *   both `'` and `’` are accepted.
 * - When the locale's group separator is whitespace (e.g. `fr-FR`), ASCII space,
 *   NBSP, and narrow NBSP are accepted.
 * - Supports non-3-digit secondary grouping (e.g. `en-IN` `1,00,000`).
 */
function parseLocalizedDecimalToHundredths(
  raw: string,
  options: {
    allowDecimals: boolean
    label: string
    locale?: string
  },
): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return null
  }
  const { decimal, group, primaryGroupSize, secondaryGroupSize } = getLocaleNumberSeparators(
    options.locale,
  )

  // Determine accepted decimal characters
  const decimalChars = decimal === '\u066B' ? ['\u066B', '.'] : [decimal]
  const decimalRegex = new RegExp(`[${decimalChars.map(escapeRegexChar).join('')}]`, 'g')
  const decimalMatches = trimmed.match(decimalRegex)
  if (decimalMatches && decimalMatches.length > 1) {
    throw new Error(`${options.label} is not a valid number.`)
  }

  let intRaw = trimmed
  let fracRaw: string | undefined
  if (decimalMatches && decimalMatches.length === 1) {
    const idx = trimmed.indexOf(decimalMatches[0])
    intRaw = trimmed.slice(0, idx)
    fracRaw = trimmed.slice(idx + 1)
  }

  if (fracRaw !== undefined) {
    if (!options.allowDecimals) {
      throw new Error(`${options.label} does not use decimals; enter a whole number.`)
    }
    if (!/^\d{1,2}$/.test(fracRaw)) {
      throw new Error(
        `${options.label} must be a non-negative number with up to 2 decimal places.`,
      )
    }
  }

  // Determine accepted group separator regex
  let groupRegex: RegExp | null = null
  if (/^\s$/.test(group)) {
    groupRegex = /[ \u00A0\u202F]/
  } else if (group === "'" || group === '\u2019') {
    groupRegex = /['\u2019]/
  } else if (group) {
    groupRegex = new RegExp(escapeRegexChar(group))
  }

  let digitsOnlyInt: string
  if (groupRegex && groupRegex.test(intRaw)) {
    const chunks = intRaw.split(groupRegex)
    if (!isValidGroupedIntegerChunks(chunks, primaryGroupSize, secondaryGroupSize)) {
      throw new Error(`${options.label} is not a valid number.`)
    }
    digitsOnlyInt = chunks.join('')
  } else {
    if (!/^\d+$/.test(intRaw)) {
      throw new Error(
        options.allowDecimals
          ? `${options.label} must be a non-negative number with up to 2 decimal places.`
          : `${options.label} does not use decimals; enter a whole number.`,
      )
    }
    digitsOnlyInt = intRaw
  }

  const whole = Number(digitsOnlyInt)
  const frac = fracRaw !== undefined ? Number(fracRaw.padEnd(2, '0')) : 0
  return whole * 100 + frac
}

/**
 * Parses a user-entered amount string into integer hundredths, enforcing the
 * currency's own decimal places and the active browser locale's decimal and
 * group separators. Never silently deletes separators. Returns `null` when empty.
 */
export function parseAmountToMinor(
  raw: string,
  currencyCode: string,
  options?: { maxMinor?: number; locale?: string },
): number | null {
  const code = currencyCode.trim().toUpperCase()
  const decimals = getCurrencyDecimals(code)
  const maxMinor = options?.maxMinor ?? MAX_SAFE_HUNDREDTHS

  const minor = parseLocalizedDecimalToHundredths(raw, {
    allowDecimals: decimals > 0,
    label: code || 'Amount',
    locale: options?.locale,
  })
  if (minor === null) {
    return null
  }
  if (!Number.isSafeInteger(minor) || minor > maxMinor) {
    throw new Error(`${code || 'Amount'} is out of range.`)
  }
  return minor
}

/**
 * Formats integer basis points (e.g. 1850 -> "18.50" in en-US, "18,50" in de-DE/fr-FR)
 * using the active locale's decimal separator.
 */
export function formatRateInput(basisPoints: number, locale?: string): string {
  const { decimal } = getLocaleNumberSeparators(locale)
  const fixed = (basisPoints / 100).toFixed(2)
  return decimal === '.' ? fixed : fixed.replace('.', decimal)
}

/**
 * Parses a localized percentage rate string (0 to 100, up to 2 decimal places)
 * into integer basis points (0 to 10000).
 */
export function parseRateToBasisPoints(raw: string, locale?: string): number {
  const bp = parseLocalizedDecimalToHundredths(raw, {
    allowDecimals: true,
    label: 'Rate',
    locale,
  })
  if (bp === null || bp < 0 || bp > 10_000) {
    throw new Error('Enter a rate between 0 and 100')
  }
  return bp
}

/**
 * Formats an ISO timestamp or YYYY-MM-DD date in the business's IANA time zone
 * using the user's browser locale.
 */
export function formatDateInBusinessTimezone(
  value: string | null | undefined,
  timezone?: string | null,
): string {
  if (!value) return '—'
  // Plain calendar date (YYYY-MM-DD): render as calendar date without shifting zones
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    const utcMidnight = new Date(Date.UTC(y, m - 1, d))
    return new Intl.DateTimeFormat(undefined, {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(utcMidnight)
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const tz = timezone && isValidIanaTimezone(timezone) ? timezone : 'UTC'
  return new Intl.DateTimeFormat(undefined, {
    timeZone: tz,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

export function formatDateTimeInBusinessTimezone(
  value: string | null | undefined,
  timezone?: string | null,
): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const tz = timezone && isValidIanaTimezone(timezone) ? timezone : 'UTC'
  return new Intl.DateTimeFormat(undefined, {
    timeZone: tz,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

/**
 * Sums amounts strictly per currency (never adding different currencies together)
 * and formats each currency separately with its own decimal places.
 */
export function formatTotalsByCurrency<T>(
  items: readonly T[],
  getCurrency: (item: T) => string,
  getAmount: (item: T) => number,
): string {
  const byCurrency = new Map<string, number>()
  for (const item of items) {
    const code = getCurrency(item).trim().toUpperCase()
    if (!code) continue
    byCurrency.set(code, (byCurrency.get(code) ?? 0) + getAmount(item))
  }
  if (byCurrency.size === 0) return '—'
  return [...byCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, total]) => formatMoney(total, code))
    .join(' · ')
}
