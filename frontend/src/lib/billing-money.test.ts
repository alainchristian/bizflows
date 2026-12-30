import { describe, expect, it } from 'vitest'
import {
  formatBillingMoney,
  minorToBillingInput,
  parseBillingInputToMinor,
} from './billing-money.ts'

describe('billing-money conversions (T4)', () => {
  it('converts RWF between whole francs and hundredths', () => {
    expect(parseBillingInputToMinor('10000', 'RWF')).toBe(1_000_000)
    expect(minorToBillingInput(1_000_000, 'RWF')).toBe('10000')
    expect(formatBillingMoney(1_000_000, 'RWF')).toBe('10,000 RWF')
    expect(parseBillingInputToMinor('', 'RWF')).toBeNull()
    expect(formatBillingMoney(null, 'RWF')).toBe('Price not set')
    expect(() => parseBillingInputToMinor('100.50', 'RWF')).toThrow(/whole number/i)
  })

  it('converts USD between two-decimal dollars and cents', () => {
    expect(parseBillingInputToMinor('25.50', 'USD')).toBe(2550)
    expect(parseBillingInputToMinor('15', 'USD')).toBe(1500)
    expect(minorToBillingInput(2550, 'USD')).toBe('25.50')
    expect(formatBillingMoney(2550, 'USD')).toBe('25.50 USD')
    expect(parseBillingInputToMinor('', 'USD')).toBeNull()
    expect(formatBillingMoney(null, 'USD')).toBe('Price not set')
    expect(() => parseBillingInputToMinor('10.123', 'USD')).toThrow(/2 decimal/i)
  })
})
