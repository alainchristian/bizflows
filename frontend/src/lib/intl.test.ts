import { describe, expect, it } from 'vitest'
import {
  COUNTRY_OPTIONS,
  CURRENCY_OPTIONS,
  formatAmountInput,
  formatMoney,
  formatRateInput,
  formatTotalsByCurrency,
  getCurrencyDecimals,
  isSupportedCurrencyCode,
  isValidCountryCode,
  isValidIanaTimezone,
  parseAmountToMinor,
  parseRateToBasisPoints,
  TIMEZONE_OPTIONS,
} from './intl.ts'

describe('frontend intl reference & money utilities', () => {
  it('offers 249 unique ISO 3166 countries, circulating <=2-decimal ISO 4217 currencies, and canonical IANA time zones (E1, R4, R6, R7)', () => {
    expect(COUNTRY_OPTIONS.length).toBe(249)
    expect(new Set(COUNTRY_OPTIONS.map((c) => c.label)).size).toBe(COUNTRY_OPTIONS.length)
    expect(isValidCountryCode('US')).toBe(true)
    expect(isValidCountryCode('JP')).toBe(true)
    expect(isValidCountryCode('XX')).toBe(false)
    for (const alias of ['DY', 'HV', 'NH', 'RH', 'UK', 'VD']) {
      expect(isValidCountryCode(alias)).toBe(false)
    }

    expect(CURRENCY_OPTIONS.length).toBeGreaterThan(135)
    expect(isSupportedCurrencyCode('USD')).toBe(true)
    expect(isSupportedCurrencyCode('JPY')).toBe(true)
    expect(isSupportedCurrencyCode('KWD')).toBe(false)
    expect(isSupportedCurrencyCode('BHD')).toBe(false)
    expect(isSupportedCurrencyCode('ZZZ')).toBe(false)
    for (const obsolete of ['HRK', 'SLL', 'ZWL', 'CUC', 'XDR', 'XSU']) {
      expect(isSupportedCurrencyCode(obsolete)).toBe(false)
    }

    expect(TIMEZONE_OPTIONS).toContain('Asia/Kolkata')
    expect(isValidIanaTimezone('Asia/Kolkata')).toBe(true)
    expect(isValidIanaTimezone('europe/paris')).toBe(true)
    expect(isValidIanaTimezone('+05:00')).toBe(false)
    for (const tz of [
      'America/Argentina/Buenos_Aires',
      'America/Indiana/Indianapolis',
      'America/Nuuk',
      'Atlantic/Faroe',
      'Pacific/Chuuk',
      'Africa/Asmara',
      'US/Eastern',
    ]) {
      expect(isValidIanaTimezone(tz)).toBe(true)
    }
  })

  it('respects currency decimal places when formatting and parsing amounts', () => {
    expect(getCurrencyDecimals('JPY')).toBe(0)
    expect(getCurrencyDecimals('USD')).toBe(2)

    expect(parseAmountToMinor('1500', 'JPY')).toBe(150_000)
    expect(() => parseAmountToMinor('15.50', 'JPY')).toThrow(/does not use decimals/i)

    expect(parseAmountToMinor('25.50', 'USD')).toBe(2550)
    expect(() => parseAmountToMinor('25.555', 'USD')).toThrow(/up to 2 decimal/i)

    expect(formatAmountInput(150_000, 'JPY')).toBe('1500')
    expect(formatAmountInput(2550, 'USD')).toBe('25.50')

    expect(formatMoney(150_000, 'JPY')).toContain('JPY')
    expect(formatMoney(150_000, 'JPY')).not.toContain('.00')
    expect(formatMoney(2550, 'USD')).toContain('USD')
  })

  it('never adds different currencies together in formatTotalsByCurrency', () => {
    const items = [
      { currencyCode: 'USD', amount: 10000 },
      { currencyCode: 'JPY', amount: 500000 },
      { currencyCode: 'USD', amount: 5000 },
    ]
    const formatted = formatTotalsByCurrency(
      items,
      (i) => i.currencyCode,
      (i) => i.amount,
    )
    expect(formatted).toContain('JPY')
    expect(formatted).toContain('USD')
    expect(formatted).toContain('5,000 JPY')
    expect(formatted).toContain('150.00 USD')
    expect(formatTotalsByCurrency([], () => 'USD', () => 0)).toBe('—')
  })

  it('R1: parses and formats amounts and rates strictly using locale decimal & group separators (en-US, de-DE, fr-FR) without silently deleting commas', () => {
    // de-DE: decimal is ',', group is '.'
    expect(parseAmountToMinor('12,50', 'EUR', { locale: 'de-DE' })).toBe(1250)
    expect(parseAmountToMinor('9,00', 'EUR', { locale: 'de-DE' })).toBe(900)
    expect(parseAmountToMinor('0,5', 'EUR', { locale: 'de-DE' })).toBe(50)
    expect(parseAmountToMinor('1.234,56', 'EUR', { locale: 'de-DE' })).toBe(123456)
    expect(parseAmountToMinor('10.000', 'JPY', { locale: 'de-DE' })).toBe(1_000_000)
    expect(formatAmountInput(1250, 'EUR', 'de-DE')).toBe('12,50')
    expect(formatAmountInput(1_000_000, 'JPY', 'de-DE')).toBe('10000')
    // Ambiguous / wrong-locale separator in de-DE MUST be refused, never silently stripped
    expect(() => parseAmountToMinor('12.50', 'EUR', { locale: 'de-DE' })).toThrow()
    expect(() => parseAmountToMinor('0.5', 'EUR', { locale: 'de-DE' })).toThrow()
    expect(() => parseAmountToMinor('10,50', 'JPY', { locale: 'de-DE' })).toThrow()

    // fr-FR: decimal is ',', group is space / NBSP / narrow NBSP
    expect(parseAmountToMinor('12,50', 'EUR', { locale: 'fr-FR' })).toBe(1250)
    expect(parseAmountToMinor('0,5', 'EUR', { locale: 'fr-FR' })).toBe(50)
    expect(parseAmountToMinor('1 234,56', 'EUR', { locale: 'fr-FR' })).toBe(123456)
    expect(parseAmountToMinor('1\u202f234,56', 'EUR', { locale: 'fr-FR' })).toBe(123456)
    expect(parseAmountToMinor('10 000', 'JPY', { locale: 'fr-FR' })).toBe(1_000_000)
    expect(formatAmountInput(1250, 'EUR', 'fr-FR')).toBe('12,50')
    expect(() => parseAmountToMinor('12.50', 'EUR', { locale: 'fr-FR' })).toThrow()
    expect(() => parseAmountToMinor('1 23,50', 'EUR', { locale: 'fr-FR' })).toThrow()

    // en-US: decimal is '.', group is ','
    expect(parseAmountToMinor('12.50', 'USD', { locale: 'en-US' })).toBe(1250)
    expect(parseAmountToMinor('0.5', 'USD', { locale: 'en-US' })).toBe(50)
    expect(parseAmountToMinor('1,234.56', 'USD', { locale: 'en-US' })).toBe(123456)
    expect(parseAmountToMinor('10,000', 'JPY', { locale: 'en-US' })).toBe(1_000_000)
    expect(formatAmountInput(1250, 'USD', 'en-US')).toBe('12.50')
    // Typing German/French comma decimal in en-US MUST be refused, NEVER turned into 1250.00!
    expect(() => parseAmountToMinor('12,50', 'USD', { locale: 'en-US' })).toThrow()
    expect(() => parseAmountToMinor('0,5', 'USD', { locale: 'en-US' })).toThrow()

    // Tax rate inputs use the exact same locale rules
    expect(parseRateToBasisPoints('18,5', 'de-DE')).toBe(1850)
    expect(parseRateToBasisPoints('18,5', 'fr-FR')).toBe(1850)
    expect(parseRateToBasisPoints('18.5', 'en-US')).toBe(1850)
    expect(formatRateInput(1850, 'de-DE')).toBe('18,50')
    expect(formatRateInput(1850, 'fr-FR')).toBe('18,50')
    expect(formatRateInput(1850, 'en-US')).toBe('18.50')
    expect(() => parseRateToBasisPoints('18,5', 'en-US')).toThrow()
    expect(() => parseRateToBasisPoints('18.5', 'de-DE')).toThrow()
  })

  it('K3: accepts ar-EG/fa-IR dot or Arabic decimal mark, de-CH apostrophe grouping, and en-IN 2-2-3 grouping while refusing ambiguous input', () => {
    // ar-EG & fa-IR: decimal is '٫' (\u066B); accept both '٫' and '.'
    expect(parseAmountToMinor('12\u066B50', 'EGP', { locale: 'ar-EG' })).toBe(1250)
    expect(parseAmountToMinor('12.50', 'EGP', { locale: 'ar-EG' })).toBe(1250)
    expect(parseAmountToMinor('12\u066B50', 'USD', { locale: 'fa-IR' })).toBe(1250)
    expect(parseAmountToMinor('12.50', 'USD', { locale: 'fa-IR' })).toBe(1250)
    expect(() => parseAmountToMinor('12,50', 'EGP', { locale: 'ar-EG' })).toThrow()
    expect(() => parseAmountToMinor('12.50\u066B1', 'EGP', { locale: 'ar-EG' })).toThrow()

    // de-CH: apostrophe grouping (' or ’)
    expect(parseAmountToMinor('1\u2019234.50', 'CHF', { locale: 'de-CH' })).toBe(123450)
    expect(parseAmountToMinor("1'234.50", 'CHF', { locale: 'de-CH' })).toBe(123450)
    expect(() => parseAmountToMinor('12,50', 'CHF', { locale: 'de-CH' })).toThrow()
    expect(() => parseAmountToMinor('1\u201923.50', 'CHF', { locale: 'de-CH' })).toThrow()

    // en-IN: Indian 2-2-3 grouping (e.g. 1,00,000 and 12,34,567.89)
    expect(parseAmountToMinor('1,00,000', 'INR', { locale: 'en-IN' })).toBe(10_000_000)
    expect(parseAmountToMinor('12,34,567.89', 'INR', { locale: 'en-IN' })).toBe(123_456_789)
    expect(parseAmountToMinor('1,00,000', 'JPY', { locale: 'en-IN' })).toBe(10_000_000)
    expect(() => parseAmountToMinor('12,50', 'INR', { locale: 'en-IN' })).toThrow()
    expect(() => parseAmountToMinor('1,23,45', 'INR', { locale: 'en-IN' })).toThrow()
  })
})
