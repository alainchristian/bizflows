import { describe, expect, it } from 'vitest'
import { fromRateBasisPoints, toRateBasisPoints } from './schemas.ts'

describe('toRateBasisPoints', () => {
  it('converts a decimal percentage string to integer basis points', () => {
    expect(toRateBasisPoints('7.25')).toBe(725)
    expect(toRateBasisPoints('20')).toBe(2000)
    expect(toRateBasisPoints('0')).toBe(0)
  })

  it('rounds away floating-point noise', () => {
    expect(toRateBasisPoints('7.1', 'en-US')).toBe(710)
  })

  it('R1: parses and formats localized rates for en-US, de-DE, and fr-FR', () => {
    expect(toRateBasisPoints('7,25', 'de-DE')).toBe(725)
    expect(toRateBasisPoints('7,25', 'fr-FR')).toBe(725)
    expect(fromRateBasisPoints(725, 'de-DE')).toBe('7,25')
    expect(fromRateBasisPoints(725, 'fr-FR')).toBe('7,25')
    expect(() => toRateBasisPoints('7,25', 'en-US')).toThrow()
  })
})

describe('fromRateBasisPoints', () => {
  it('converts integer basis points back to a 2-decimal percentage string', () => {
    expect(fromRateBasisPoints(725)).toBe('7.25')
    expect(fromRateBasisPoints(2000)).toBe('20.00')
    expect(fromRateBasisPoints(0)).toBe('0.00')
  })
})
