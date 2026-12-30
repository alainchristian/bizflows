/**
 * Single backend reference module for ISO 3166-1 alpha-2 countries,
 * ISO 4217 currencies (<= 2 decimal places), money formatting, and IANA time zones.
 *
 * Uses built-in `Intl` APIs with zero external dependencies.
 */

const NON_COUNTRY_REGION_CODES = new Set([
  'AC', 'AN', 'BU', 'CP', 'CQ', 'CS', 'DD', 'DG', 'EA', 'EU', 'EZ',
  'FX', 'IC', 'NT', 'QO', 'SU', 'TA', 'TP', 'UN', 'XA', 'XB', 'XK',
  'YD', 'YU', 'ZR', 'ZZ',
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
export function getCurrencyFractionDigits(currencyCode: string): number {
  const code = currencyCode.trim().toUpperCase();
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

const allIntlCurrencies = Intl.supportedValuesOf('currency');

/**
 * Currencies with more than 2 decimal places cannot be stored accurately in
 * integer hundredths and are excluded until finer precision is supported.
 */
export const UNSUPPORTED_HIGH_DECIMAL_CURRENCIES: readonly string[] = allIntlCurrencies
  .filter((code) => getCurrencyFractionDigits(code) > 2)
  .sort();

export const SUPPORTED_CURRENCY_CODES: readonly string[] = allIntlCurrencies
  .filter((code) => getCurrencyFractionDigits(code) <= 2)
  .sort();

export const SUPPORTED_CURRENCY_SET: ReadonlySet<string> = new Set(SUPPORTED_CURRENCY_CODES);

export function isSupportedCurrencyCode(code: unknown): code is string {
  return typeof code === 'string' && SUPPORTED_CURRENCY_SET.has(code);
}

const ianaTimezoneSet: ReadonlySet<string> = new Set([
  'UTC',
  ...Intl.supportedValuesOf('timeZone'),
]);

export function isValidIanaTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz.trim().length === 0) return false;
  if (ianaTimezoneSet.has(tz)) return true;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezoneOrUtc(tz: string | null | undefined): string {
  if (!tz) return 'UTC';
  const trimmed = tz.trim();
  return isValidIanaTimezone(trimmed) ? trimmed : 'UTC';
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
