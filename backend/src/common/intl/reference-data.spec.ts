import { describe, expect, it } from 'vitest';
import {
  formatCsvMoney,
  formatDateInTimezone,
  formatMoney,
  getCurrencyFractionDigits,
  ISO_3166_COUNTRY_CODES,
  isSupportedCurrencyCode,
  isValidCountryCode,
  isValidIanaTimezone,
  normalizeTimezoneOrUtc,
  SUPPORTED_CURRENCY_CODES,
  UNSUPPORTED_HIGH_DECIMAL_CURRENCIES,
} from './reference-data.js';

describe('intl reference-data', () => {
  it('includes ISO 3166 country codes worldwide and rejects unknown codes', () => {
    expect(ISO_3166_COUNTRY_CODES.length).toBeGreaterThan(200);
    expect(isValidCountryCode('US')).toBe(true);
    expect(isValidCountryCode('JP')).toBe(true);
    expect(isValidCountryCode('BR')).toBe(true);
    expect(isValidCountryCode('RW')).toBe(true);
    expect(isValidCountryCode('XX')).toBe(false);
    expect(isValidCountryCode('ZZ')).toBe(false);
    expect(isValidCountryCode('us')).toBe(false);
  });

  it('includes ISO 4217 currencies with <= 2 decimals and excludes >2-decimal currencies', () => {
    expect(SUPPORTED_CURRENCY_CODES.length).toBeGreaterThan(140);
    expect(isSupportedCurrencyCode('USD')).toBe(true);
    expect(isSupportedCurrencyCode('EUR')).toBe(true);
    expect(isSupportedCurrencyCode('JPY')).toBe(true);
    expect(isSupportedCurrencyCode('RWF')).toBe(true);
    expect(isSupportedCurrencyCode('ZZZ')).toBe(false);

    for (const code of ['BHD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']) {
      expect(UNSUPPORTED_HIGH_DECIMAL_CURRENCIES).toContain(code);
      expect(isSupportedCurrencyCode(code)).toBe(false);
    }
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

  it('validates IANA time zones and falls back invalid values to UTC', () => {
    expect(isValidIanaTimezone('UTC')).toBe(true);
    expect(isValidIanaTimezone('America/New_York')).toBe(true);
    expect(isValidIanaTimezone('Asia/Tokyo')).toBe(true);
    expect(isValidIanaTimezone('Pacific/Auckland')).toBe(true);
    expect(isValidIanaTimezone('Mars/Olympus')).toBe(false);
    expect(normalizeTimezoneOrUtc('Invalid/Zone')).toBe('UTC');
    expect(normalizeTimezoneOrUtc('America/New_York')).toBe('America/New_York');
  });

  it('formats timestamps into the business time zone including DST', () => {
    // 2026-03-08 06:30 UTC: America/New_York is UTC-5 (EST) -> 01:30 local -> 2026-03-08
    // 2026-03-08 07:30 UTC: America/New_York is UTC-4 (EDT) -> 03:30 local -> 2026-03-08
    // 2026-07-01 02:30 UTC: America/New_York is UTC-4 (EDT) -> 22:30 previous day -> 2026-06-30
    expect(formatDateInTimezone('2026-07-01T02:30:00.000Z', 'America/New_York')).toBe('2026-06-30');
    // 2026-07-01 16:30 UTC: Asia/Tokyo is UTC+9 -> 01:30 next day -> 2026-07-02
    expect(formatDateInTimezone('2026-07-01T16:30:00.000Z', 'Asia/Tokyo')).toBe('2026-07-02');
  });
});
