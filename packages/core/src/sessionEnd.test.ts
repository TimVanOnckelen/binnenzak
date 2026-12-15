import { describe, expect, it } from 'vitest'
import { SESSION_ENDED_PARAM, SESSION_END_VALUES, sessionEndReason, sessionEndValue } from './sessionEnd'

// #13 en #108 (B-51): dezelfde parser voor Gezinsplan (het scherm "Je sessie is beëindigd") en de
// launcher (doorverwijzing van oude links). Alleen exacte waarden uit de allowlist tellen.

describe('sessionEndReason', () => {
  it.each([
    ['?sessie=beeindigd', 'afgemeld'],
    ['?sessie=tabblad', 'tabblad'],
    ['?sessie=gedeeld', 'gedeeld'],
  ])('%s → %s', (search, reden) => {
    expect(sessionEndReason(search)).toBe(reden)
  })

  it.each(['', '?sessie=', '?sessie=Beeindigd', '?sessie=afgemeld', '?sessie=https://evil.example', '?foo=bar', '?sessie=beeindigd%00'])('%s → null', (search) => {
    expect(sessionEndReason(search)).toBeNull()
  })
})

describe('sessionEndValue', () => {
  it('geeft de waarde uit de allowlist terug, nooit de invoer zelf', () => {
    const invoer = 'beeindigd'
    const uit = sessionEndValue(`?${SESSION_ENDED_PARAM}=${invoer}`)
    expect(uit).toBe('beeindigd')
    expect(SESSION_END_VALUES).toContain(uit)
  })

  it('de allowlist is exact beeindigd, tabblad en gedeeld', () => {
    expect([...SESSION_END_VALUES].sort()).toEqual(['beeindigd', 'gedeeld', 'tabblad'])
    expect(SESSION_ENDED_PARAM).toBe('sessie')
  })
})
