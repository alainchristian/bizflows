import { describe, expect, it } from 'vitest';
import {
  canonicalizeIanaTimezone,
  formatCsvMoney,
  formatDateInTimezone,
  formatMoney,
  getCurrencyFractionDigits,
  hasValidCurrencyDecimals,
  ISO_3166_COUNTRY_CODES,
  isSupportedCurrencyCode,
  isValidCountryCode,
  isValidIanaTimezone,
  localMidnightToUtcDate,
  localMidnightToUtcIso,
  normalizeTimezoneOrUtc,
  SUPPORTED_CURRENCY_CODES,
  UNSUPPORTED_HIGH_DECIMAL_CURRENCIES,
} from './reference-data.js';

describe('intl reference-data', () => {
  it('includes ISO 3166 country codes worldwide without duplicates and rejects old alias codes (R6)', () => {
    expect(ISO_3166_COUNTRY_CODES.length).toBe(249);
    expect(isValidCountryCode('US')).toBe(true);
    expect(isValidCountryCode('JP')).toBe(true);
    expect(isValidCountryCode('BR')).toBe(true);
    expect(isValidCountryCode('RW')).toBe(true);
    expect(isValidCountryCode('GB')).toBe(true);
    expect(isValidCountryCode('XX')).toBe(false);
    expect(isValidCountryCode('ZZ')).toBe(false);
    expect(isValidCountryCode('us')).toBe(false);
    // R6: Deprecated/alias codes must not be accepted
    for (const alias of ['DY', 'HV', 'NH', 'RH', 'UK', 'VD']) {
      expect(isValidCountryCode(alias)).toBe(false);
    }
  });

  it('includes ISO 4217 currencies with <= 2 decimals and excludes >2-decimal and obsolete/non-country currencies (R7)', () => {
    expect(SUPPORTED_CURRENCY_CODES.length).toBeGreaterThan(135);
    expect(isSupportedCurrencyCode('USD')).toBe(true);
    expect(isSupportedCurrencyCode('EUR')).toBe(true);
    expect(isSupportedCurrencyCode('JPY')).toBe(true);
    expect(isSupportedCurrencyCode('RWF')).toBe(true);
    expect(isSupportedCurrencyCode('ZZZ')).toBe(false);

    for (const code of ['BHD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']) {
      expect(UNSUPPORTED_HIGH_DECIMAL_CURRENCIES).toContain(code);
      expect(isSupportedCurrencyCode(code)).toBe(false);
    }
    // R7: Retired and non-country currencies must be excluded
    for (const obsolete of ['HRK', 'SLL', 'ZWL', 'CUC', 'XDR', 'XSU']) {
      expect(isSupportedCurrencyCode(obsolete)).toBe(false);
    }
    // R5: Decimal precision helper
    expect(hasValidCurrencyDecimals(100, 'JPY')).toBe(true);
    expect(hasValidCurrencyDecimals(150, 'JPY')).toBe(false);
    expect(hasValidCurrencyDecimals(150, 'USD')).toBe(true);
  });

  it('formats money and CSV amounts using each currency decimal places', () => {
    expect(getCurrencyFractionDigits('JPY')).toBe(0);
    expect(getCurrencyFractionDigits('USD')).toBe(2);
    expect(formatMoney(1000000, 'JPY')).toBe('10,000 JPY');
    expect(formatMoney(10050, 'JPY')).toBe('100.50 JPY');
    expect(formatMoney(2550, 'USD')).toBe('25.50 USD');
    expect(formatCsvMoney(1000000, 'JPY')).toBe('10000');
    expect(formatCsvMoney(2550, 'USD')).toBe('25.50');
  });

  it('validates IANA time zones only, rejects offsets, canonicalizes casing, and falls back invalid values to UTC (R4)', () => {
    expect(isValidIanaTimezone('UTC')).toBe(true);
    expect(isValidIanaTimezone('America/New_York')).toBe(true);
    expect(isValidIanaTimezone('Asia/Tokyo')).toBe(true);
    expect(isValidIanaTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidIanaTimezone('Pacific/Auckland')).toBe(true);
    expect(canonicalizeIanaTimezone('europe/paris')).toBe('Europe/Paris');
    expect(canonicalizeIanaTimezone('asia/kolkata')).toBe('Asia/Kolkata');
    expect(canonicalizeIanaTimezone('utc')).toBe('UTC');
    // Offset strings must be rejected (Postgres interprets signs backwards)
    expect(isValidIanaTimezone('+05:00')).toBe(false);
    expect(isValidIanaTimezone('-04:00')).toBe(false);
    expect(isValidIanaTimezone('GMT+05:00')).toBe(false);
    expect(isValidIanaTimezone('Mars/Olympus')).toBe(false);
    expect(normalizeTimezoneOrUtc('Invalid/Zone')).toBe('UTC');
    expect(normalizeTimezoneOrUtc('+05:00')).toBe('UTC');
    expect(normalizeTimezoneOrUtc('europe/paris')).toBe('Europe/Paris');

    // K2: All valid IANA link/alias names accepted by Intl.DateTimeFormat must be accepted
    for (const tz of [
      'America/Argentina/Buenos_Aires',
      'America/Indiana/Indianapolis',
      'America/Nuuk',
      'Atlantic/Faroe',
      'Pacific/Chuuk',
      'Africa/Asmara',
      'US/Eastern',
    ]) {
      expect(isValidIanaTimezone(tz)).toBe(true);
      expect(normalizeTimezoneOrUtc(tz)).not.toBe('UTC');
    }
  });

  it('formats timestamps into the business time zone including DST', () => {
    // 2026-07-01 02:30 UTC: America/New_York is UTC-4 (EDT) -> 22:30 previous day -> 2026-06-30
    expect(formatDateInTimezone('2026-07-01T02:30:00.000Z', 'America/New_York')).toBe('2026-06-30');
    // 2026-07-01 16:30 UTC: Asia/Tokyo is UTC+9 -> 01:30 next day -> 2026-07-02
    expect(formatDateInTimezone('2026-07-01T16:30:00.000Z', 'Asia/Tokyo')).toBe('2026-07-02');
    // Invalid time zone falls back to UTC
    expect(formatDateInTimezone('2026-07-01T02:30:00.000Z', 'Invalid/Zone')).toBe('2026-07-01');
  });

  it('computes exact UTC bounds for local midnights across zones and DST transitions', () => {
    expect(localMidnightToUtcIso('2026-07-01', 'UTC')).toBe('2026-07-01T00:00:00.000Z');
    // Asia/Tokyo (UTC+9): 2026-07-01 00:00 JST = 2026-06-30 15:00 UTC
    expect(localMidnightToUtcIso('2026-07-01', 'Asia/Tokyo')).toBe('2026-06-30T15:00:00.000Z');
    // America/New_York spring forward (2026-03-08: 23-hour day)
    const springStart = localMidnightToUtcDate('2026-03-08', 'America/New_York');
    const springEnd = localMidnightToUtcDate('2026-03-09', 'America/New_York');
    expect(springStart.toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(springEnd.toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect((springEnd.getTime() - springStart.getTime()) / 3_600_000).toBe(23);
    // America/New_York fall back (2026-11-01: 25-hour day)
    const fallStart = localMidnightToUtcDate('2026-11-01', 'America/New_York');
    const fallEnd = localMidnightToUtcDate('2026-11-02', 'America/New_York');
    expect(fallStart.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(fallEnd.toISOString()).toBe('2026-11-02T05:00:00.000Z');
    expect((fallEnd.getTime() - fallStart.getTime()) / 3_600_000).toBe(25);
    // Invalid time zone behaves as UTC
    expect(localMidnightToUtcIso('2026-07-01', 'Not/A_Zone')).toBe('2026-07-01T00:00:00.000Z');
  });
});
