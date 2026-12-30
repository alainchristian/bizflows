import { describe, expect, it } from 'vitest'
import {
  COUNTRY_OPTIONS,
  CURRENCY_OPTIONS,
  formatAmountInput,
  formatMoney,
  formatTotalsByCurrency,
  getCurrencyDecimals,
  isSupportedCurrencyCode,
  isValidCountryCode,
  parseAmountToMinor,
} from './intl.ts'

describe('frontend intl reference & money utilities', () => {
  it('offers ISO 3166 countries and ISO 4217 currencies (excluding >2-decimal currencies)', () => {
    expect(COUNTRY_OPTIONS.length).toBeGreaterThan(200)
    expect(isValidCountryCode('US')).toBe(true)
    expect(isValidCountryCode('JP')).toBe(true)
    expect(isValidCountryCode('XX')).toBe(false)

    expect(CURRENCY_OPTIONS.length).toBeGreaterThan(140)
    expect(isSupportedCurrencyCode('USD')).toBe(true)
    expect(isSupportedCurrencyCode('JPY')).toBe(true)
    expect(isSupportedCurrencyCode('KWD')).toBe(false)
    expect(isSupportedCurrencyCode('BHD')).toBe(false)
    expect(isSupportedCurrencyCode('ZZZ')).toBe(false)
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
})
