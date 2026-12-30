/**
 * Single backend reference module for ISO 3166-1 alpha-2 countries,
 * ISO 4217 currencies (<= 2 decimal places), money formatting, and IANA time zones.
 *
 * Uses built-in `Intl` APIs with zero external dependencies.
 */

const NON_COUNTRY_REGION_CODES = new Set([
  'AC', 'AN', 'BU', 'CP', 'CQ', 'CS', 'DD', 'DG', 'DY', 'EA', 'EU', 'EZ',
  'FX', 'HV', 'IC', 'NH', 'NT', 'QO', 'RH', 'SU', 'TA', 'TP', 'UK', 'UN',
  'VD', 'XA', 'XB', 'XK', 'YD', 'YU', 'ZR', 'ZZ',
]);

function buildCountryCodes(): readonly string[] {
  const dn = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const codes: string[] = [];
  for (let a = 65; a <= 90; a += 1) {
    for (let b = 65; b <= 90; b += 1) {
      const code = String.fromCharCode(a, b);
      if (!NON_COUNTRY_REGION_CODES.has(code) && dn.of(code)) {
        codes.push(code);
      }
    }
  }
  return codes;
}

export const ISO_3166_COUNTRY_CODES: readonly string[] = buildCountryCodes();
export const ISO_3166_COUNTRY_SET: ReadonlySet<string> = new Set(ISO_3166_COUNTRY_CODES);

export function isValidCountryCode(code: unknown): code is string {
  return typeof code === 'string' && ISO_3166_COUNTRY_SET.has(code);
}

const currencyDecimalsCache = new Map<string, number>();

/**
 * Returns the ISO 4217 standard number of decimal places for a currency code
 * using `Intl.NumberFormat` (e.g. 0 for JPY/RWF/UGX, 2 for USD/EUR, 3 for KWD/BHD).
 */
export function getCurrencyFractionDigits(currencyCode?: string | null): number {
  const code = (currencyCode ?? '').trim().toUpperCase();
  if (!code) return 2;
  const cached = currencyDecimalsCache.get(code);
  if (cached !== undefined) return cached;
  try {
    const resolved = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: code,
    }).resolvedOptions();
    const digits = resolved.maximumFractionDigits ?? 2;
    currencyDecimalsCache.set(code, digits);
    return digits;
  } catch {
    return 2;
  }
}

const EXCLUDED_OBSOLETE_OR_NON_COUNTRY_CURRENCIES = new Set([
  'CUC', // Cuban Convertible Peso (retired)
  'HRK', // Croatian Kuna (replaced by EUR)
  'SLL', // Old Sierra Leonean Leone (replaced by SLE)
  'XDR', // IMF Special Drawing Rights (not a country currency)
  'XSU', // SUCRE unit of account (not a country currency)
  'ZWL', // Old Zimbabwean Dollar (replaced by ZWG)
]);

const allIntlCurrencies = Intl.supportedValuesOf('currency');

/**
 * Currencies with more than 2 decimal places cannot be stored accurately in
 * integer hundredths and are excluded until finer precision is supported.
 */
export const UNSUPPORTED_HIGH_DECIMAL_CURRENCIES: readonly string[] = allIntlCurrencies
  .filter((code) => getCurrencyFractionDigits(code) > 2)
  .sort();

export const SUPPORTED_CURRENCY_CODES: readonly string[] = allIntlCurrencies
  .filter(
    (code) =>
      getCurrencyFractionDigits(code) <= 2 &&
      !EXCLUDED_OBSOLETE_OR_NON_COUNTRY_CURRENCIES.has(code),
  )
  .sort();

export const SUPPORTED_CURRENCY_SET: ReadonlySet<string> = new Set(SUPPORTED_CURRENCY_CODES);

export function isSupportedCurrencyCode(code: unknown): code is string {
  return typeof code === 'string' && SUPPORTED_CURRENCY_SET.has(code);
}

/**
 * Returns true if an integer hundredths amount respects the currency's decimal
 * places (0-decimal currencies accept whole amounts only, i.e. divisible by 100).
 */
export function hasValidCurrencyDecimals(minorUnits: number, currencyCode: string): boolean {
  if (getCurrencyFractionDigits(currencyCode) === 0) {
    return minorUnits % 100 === 0;
  }
  return true;
}

const MODERN_IANA_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Yangon',
  'Europe/Kyiv',
] as const;

export const IANA_TIMEZONE_NAMES: readonly string[] = Array.from(
  new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), ...MODERN_IANA_TIMEZONES]),
).sort();

const CANONICAL_IANA_TIMEZONE_MAP: ReadonlyMap<string, string> = new Map(
  IANA_TIMEZONE_NAMES.map((tz) => [tz.toLowerCase(), tz]),
);

const FIXED_OFFSET_TIMEZONE_PATTERN = /^[+-]\d|^(?:GMT|UTC)[+-]/i;

/**
 * Returns the canonical IANA time zone name for any time zone accepted by
 * `Intl.DateTimeFormat` (including IANA link/alias names such as
 * `America/Argentina/Buenos_Aires`, `America/Nuuk`, `US/Eastern`, and
 * case-insensitive spellings like `europe/paris`), or `null` if invalid or a
 * fixed offset string (e.g. `+05:00`, `-04:00`, `GMT+5`).
 */
export function canonicalizeIanaTimezone(tz: unknown): string | null {
  if (typeof tz !== 'string') return null;
  const trimmed = tz.trim();
  if (trimmed.length === 0 || FIXED_OFFSET_TIMEZONE_PATTERN.test(trimmed)) {
    return null;
  }
  const known = CANONICAL_IANA_TIMEZONE_MAP.get(trimmed.toLowerCase());
  if (known) return known;
  try {
    const resolved = new Intl.DateTimeFormat('en', { timeZone: trimmed }).resolvedOptions()
      .timeZone;
    if (!resolved || FIXED_OFFSET_TIMEZONE_PATTERN.test(resolved)) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
}

export function isValidIanaTimezone(tz: unknown): tz is string {
  return canonicalizeIanaTimezone(tz) !== null;
}

export function normalizeTimezoneOrUtc(tz: string | null | undefined): string {
  return canonicalizeIanaTimezone(tz) ?? 'UTC';
}

/**
 * Formats an integer hundredths amount for PDFs and server-rendered text
 * using the currency's own decimal places (0 for zero-decimal currencies when
 * whole, 2 for two-decimal currencies; preserves fractional hundredths if
 * historical data has any so nothing is rounded away).
 */
export function formatMoney(minorUnits: number, currencyCode?: string | null): string {
  const code = (currencyCode ?? '').trim().toUpperCase();
  const decimals = code ? getCurrencyFractionDigits(code) : 2;
  const isNegative = minorUnits < 0;
  const absMinor = Math.abs(Math.trunc(minorUnits));
  const whole = Math.floor(absMinor / 100);
  const frac = absMinor % 100;
  const sign = isNegative && absMinor > 0 ? '-' : '';
  const wholeStr = new Intl.NumberFormat('en', { useGrouping: true }).format(whole);
  const suffix = code ? ` ${code}` : '';

  if (decimals === 0 && frac === 0) {
    return `${sign}${wholeStr}${suffix}`;
  }
  return `${sign}${wholeStr}.${String(frac).padStart(2, '0')}${suffix}`;
}

/**
 * Formats an integer hundredths amount for CSV export (plain ungrouped numeric
 * string using the currency's own decimal places).
 */
export function formatCsvMoney(minorUnits: number, currencyCode?: string | null): string {
  const code = (currencyCode ?? '').trim().toUpperCase();
  const decimals = code ? getCurrencyFractionDigits(code) : 2;
  const isNegative = minorUnits < 0;
  const absMinor = Math.abs(Math.trunc(minorUnits));
  const whole = Math.floor(absMinor / 100);
  const frac = absMinor % 100;
  const sign = isNegative && absMinor > 0 ? '-' : '';

  if (decimals === 0 && frac === 0) {
    return `${sign}${whole}`;
  }
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Formats a Date or ISO timestamp as YYYY-MM-DD in the given IANA time zone
 * (falling back to UTC if the time zone is invalid).
 */
export function formatDateInTimezone(value: Date | string, timezone?: string | null): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const tz = normalizeTimezoneOrUtc(timezone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '0000';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Converts a local calendar date (`YYYY-MM-DD`) at 00:00:00 in `timezone`
 * into the exact UTC `Date` instant, handling DST transitions accurately.
 * Invalid time zones fall back to UTC.
 */
export function localMidnightToUtcDate(yyyyMmDd: string, timezone?: string | null): Date {
  const tz = normalizeTimezoneOrUtc(timezone);
  const [year, month, day] = yyyyMmDd.split('-').map(Number);
  const targetAsUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  if (tz === 'UTC') {
    return new Date(targetAsUtcMs);
  }

  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  let guessMs = targetAsUtcMs;
  for (let i = 0; i < 2; i += 1) {
    const parts = dtf.formatToParts(new Date(guessMs));
    const y = Number(parts.find((p) => p.type === 'year')?.value ?? year);
    const m = Number(parts.find((p) => p.type === 'month')?.value ?? month);
    const d = Number(parts.find((p) => p.type === 'day')?.value ?? day);
    const rawH = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const h = rawH === 24 ? 0 : rawH;
    const min = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const s = Number(parts.find((p) => p.type === 'second')?.value ?? 0);
    const wallAsUtcMs = Date.UTC(y, m - 1, d, h, min, s);
    const diffMs = targetAsUtcMs - wallAsUtcMs;
    guessMs += diffMs;
    if (diffMs === 0) break;
  }

  return new Date(guessMs);
}

export function localMidnightToUtcIso(yyyyMmDd: string, timezone?: string | null): string {
  return localMidnightToUtcDate(yyyyMmDd, timezone).toISOString();
}
