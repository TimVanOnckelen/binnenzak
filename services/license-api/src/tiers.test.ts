import { describe, expect, it } from 'vitest'
import { TIERS, tierLimit, tierStatus, subscriptionTierStatus } from './tiers'

// Bouwplan #20 §7, ST1–ST8 (B-29): staffels tot-25, tot-100, tot-500; zwaar overschreden vanaf +25%.

describe('staffels (B-29)', () => {
  it('de tabel is exact tot-25, tot-100 en tot-500', () => {
    expect(TIERS).toEqual({ 'tot-25': 25, 'tot-100': 100, 'tot-500': 500 })
    expect(Object.isFrozen(TIERS)).toBe(true)
  })

  it('ST1: 25 bij tot-25 is binnen', () => {
    expect(tierStatus(25, tierLimit('tot-25'))).toBe('binnen')
  })

  it('ST2 en ST3: 26 en 31 bij tot-25 zijn overschreden', () => {
    expect(tierStatus(26, 25)).toBe('overschreden')
    expect(tierStatus(31, 25)).toBe('overschreden')
  })

  it('ST4: 32 bij tot-25 is zwaar overschreden (32 × 4 = 128 ≥ 25 × 5 = 125)', () => {
    expect(tierStatus(32, 25)).toBe('zwaar-overschreden')
  })

  it('ST5: tot-100: 124 overschreden, 125 en 126 zwaar overschreden', () => {
    expect(tierStatus(124, tierLimit('tot-100'))).toBe('overschreden')
    expect(tierStatus(125, tierLimit('tot-100'))).toBe('zwaar-overschreden')
    expect(tierStatus(126, tierLimit('tot-100'))).toBe('zwaar-overschreden')
  })

  it('ST6: 0 actief is binnen', () => {
    expect(tierStatus(0, 25)).toBe('binnen')
  })

  it('ST7: een onbekende staffel geeft onbekend en geen grens', () => {
    expect(tierLimit('pilot')).toBeNull()
    expect(tierStatus(3, tierLimit('pilot'))).toBe('onbekend')
  })

  it('ST7: namen van het prototype van een object zijn geen staffel', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) expect(tierLimit(name)).toBeNull()
  })

  it('ST8: tot-500: 500 binnen, 501 overschreden, 624 overschreden, 625 zwaar overschreden', () => {
    const limit = tierLimit('tot-500')
    expect(limit).toBe(500)
    expect(tierStatus(500, limit)).toBe('binnen')
    expect(tierStatus(501, limit)).toBe('overschreden')
    expect(tierStatus(624, limit)).toBe('overschreden')
    expect(tierStatus(625, limit)).toBe('zwaar-overschreden')
  })

  it('de grens van +25% is exact actief × 4 ≥ grens × 5, voor elke staffel en elk aantal', () => {
    for (const limit of Object.values(TIERS)) {
      for (let active = 0; active <= limit * 2; active++) {
        const expected = active <= limit ? 'binnen' : active * 4 >= limit * 5 ? 'zwaar-overschreden' : 'overschreden'
        expect(tierStatus(active, limit)).toBe(expected)
      }
    }
  })

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])('weigert een ongeldig aantal %s', (n) => {
    expect(() => tierStatus(n, 25)).toThrow()
  })

  it('zonder abonnement: null; met abonnement: grens en status', () => {
    expect(subscriptionTierStatus(null, 40)).toBeNull()
    expect(subscriptionTierStatus({ tier: 'tot-25' }, 40)).toEqual({ tierLimit: 25, tierStatus: 'zwaar-overschreden' })
    expect(subscriptionTierStatus({ tier: 'pilot' }, 40)).toEqual({ tierLimit: null, tierStatus: 'onbekend' })
  })
})
