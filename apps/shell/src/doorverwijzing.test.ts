import { describe, expect, it } from 'vitest'
import { sessieDoorverwijzing } from './doorverwijzing'

// #108, B-51, shell.md §1.3: oude links met ?sessie= gaan van / naar /gezinsplan/, strikt en zonder
// open redirect. Elk voorbeeld uit de tabel in de spec.

const splits = (url: string) => {
  const u = new URL(url, 'https://app.binnenzak.be')
  return [u.pathname, u.search] as const
}

describe('sessieDoorverwijzing (B-51)', () => {
  it.each([
    ['/?sessie=beeindigd', '/gezinsplan/?sessie=beeindigd'],
    ['/?sessie=tabblad', '/gezinsplan/?sessie=tabblad'],
    ['/?sessie=gedeeld', '/gezinsplan/?sessie=gedeeld'],
    ['/index.html?sessie=beeindigd', '/gezinsplan/?sessie=beeindigd'],
  ])('%s → %s', (url, doel) => {
    expect(sessieDoorverwijzing(...splits(url))).toBe(doel)
  })

  it.each([
    '/?sessie=Beeindigd',
    '/?sessie=',
    '/?sessie',
    '/?sessie=https://evil.example',
    '/?sessie=//evil.example',
    '/?sessie=%2F%2Fevil',
    '/?sessie=beeindigd&sessie=tabblad',
    '/?sessie=beeindigd&x=1',
    '/?x=1&sessie=beeindigd',
    '/?foo=bar',
    '/',
    '/?',
    '/?sessie=beeindigd%20',
    '/?SESSIE=beeindigd',
    '/gezinsplan/?sessie=beeindigd',
    '/bestaat-niet?sessie=beeindigd',
    '/index.htm?sessie=beeindigd',
  ])('%s → geen navigatie', (url) => {
    expect(sessieDoorverwijzing(...splits(url))).toBeNull()
  })

  it('een pad met een dubbele slash of een andere host komt nooit in de bestemming', () => {
    expect(sessieDoorverwijzing('//evil.example/', '?sessie=beeindigd')).toBeNull()
    expect(sessieDoorverwijzing('/', '?sessie=beeindigd#//evil.example')).toBeNull()
  })

  it('elke bestemming is het vaste pad plus een waarde uit de allowlist', () => {
    for (const waarde of ['beeindigd', 'tabblad', 'gedeeld']) {
      const doel = sessieDoorverwijzing('/', `?sessie=${waarde}`)
      expect(doel).toMatch(/^\/gezinsplan\/\?sessie=(beeindigd|tabblad|gedeeld)$/)
      // Relatief tegenover de origin: blijft altijd op dezelfde host.
      expect(new URL(doel!, 'https://app.binnenzak.be').origin).toBe('https://app.binnenzak.be')
    }
  })
})
