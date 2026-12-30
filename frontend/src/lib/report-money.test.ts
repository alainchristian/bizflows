import { describe, expect, it } from 'vitest'
import { formatReportLabel, formatReportMoney } from './report-money.ts'

describe('formatReportMoney (T1)', () => {
  it('formats RWF whole francs with thousands separators and no decimals', () => {
    expect(formatReportMoney(1_000_000, 'RWF')).toBe('10,000 RWF')
    expect(formatReportMoney(250_000_000, 'RWF')).toBe('2,500,000 RWF')
  })

  it('formats RWF with a non-zero fraction without rounding it away', () => {
    expect(formatReportMoney(10_050, 'RWF')).toBe('100.50 RWF')
    expect(formatReportMoney(1, 'RWF')).toBe('0.01 RWF')
    expect(formatReportMoney(1_000_005, 'RWF')).toBe('10,000.05 RWF')
  })

  it('formats USD and other currencies with two decimals and thousands separators', () => {
    expect(formatReportMoney(2_550, 'USD')).toBe('25.50 USD')
    expect(formatReportMoney(100_000, 'USD')).toBe('1,000.00 USD')
    expect(formatReportMoney(123_456, 'EUR')).toBe('1,234.56 EUR')
  })

  it('formats zero cleanly for RWF and USD', () => {
    expect(formatReportMoney(0, 'RWF')).toBe('0 RWF')
    expect(formatReportMoney(0, 'USD')).toBe('0.00 USD')
    expect(formatReportMoney(-0, 'USD')).toBe('0.00 USD')
  })

  it('formats negative amounts accurately without rounding', () => {
    expect(formatReportMoney(-1_000_000, 'RWF')).toBe('-10,000 RWF')
    expect(formatReportMoney(-10_075, 'RWF')).toBe('-100.75 RWF')
    expect(formatReportMoney(-123_456, 'USD')).toBe('-1,234.56 USD')
  })

  it('formats large amounts without floating-point loss', () => {
    expect(formatReportMoney(98_765_432_100, 'RWF')).toBe('987,654,321 RWF')
    expect(formatReportMoney(98_765_432_199, 'RWF')).toBe('987,654,321.99 RWF')
    expect(formatReportMoney(98_765_432_199, 'USD')).toBe('987,654,321.99 USD')
  })

  it('maps sent status to Issued (INSTRUCTION-013 Part B)', () => {
    expect(formatReportLabel('sent')).toBe('Issued')
    expect(formatReportLabel('partially_paid')).toBe('Partially paid')
  })
})
