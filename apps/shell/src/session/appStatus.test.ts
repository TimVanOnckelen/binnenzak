import { beforeAll, describe, expect, it, vi } from 'vitest'
import { parseJwks, type TrustedJwks } from '@binnenzak/license'
import { DAY, T0, generateTestKey, jwksOf, memoryStorage, signTestToken, validClaims, type TestKey } from '../../../../packages/license/src/testkit'
import { APPS } from '../apps'
import { appStatus, kopStatus } from './appStatus'
import { leesLicentie, type ShellLicentie } from './licentie'

// #107 deel 3, shell.md §5.2 en §9.4 T2. Echte tokens uit de testkit, getekend met WebCrypto en
// geverifieerd met verifyLicenseToken: de tests gaan door dezelfde weg als de shell.

let key: TestKey
let vreemd: TestKey
let jwks: TrustedJwks
beforeAll(async () => {
  key = await generateTestKey('test-1')
  vreemd = await generateTestKey('test-1') // zelfde kid, andere sleutel: een vervalsing
  jwks = parseJwks(jwksOf(key))
})

const GEZINSPLAN = APPS.find((a) => a.id === 'gezinsplan')!
const at = (sec: number) => () => sec * 1000

async function lees(claims: Record<string, unknown> | null, { now = at(T0 + DAY), signer = key } = {}): Promise<ShellLicentie> {
  const storage = memoryStorage()
  if (claims) storage.setItem('binnenzak_license_token', await signTestToken(claims, signer))
  return leesLicentie({ gebruik: 'organisatie', storage, jwks, now })
}

describe('appStatus (T2)', () => {
  it('gratis: altijd actief (B-10), ook met een token zonder de app', async () => {
    const snapshot = await lees(validClaims({ apps: [] }))
    expect(appStatus(GEZINSPLAN, { gebruik: 'gratis', snapshot })).toBe('actief')
    expect(appStatus(GEZINSPLAN, { gebruik: 'gratis', snapshot: { claims: null } })).toBe('actief')
  })

  it('geen keuze: actief (een app zonder keuze gedraagt zich als gratis, shell.md §3.1)', () => {
    expect(appStatus(GEZINSPLAN, { gebruik: null, snapshot: { claims: null } })).toBe('actief')
  })

  it('geldige token met gezinsplan in apps: actief', async () => {
    const snapshot = await lees(validClaims())
    expect(snapshot.claims).not.toBeNull()
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot })).toBe('actief')
  })

  it('geldige token zonder gezinsplan in apps: niet-in-abonnement', async () => {
    const snapshot = await lees(validClaims({ apps: ['netwerkkaart'] }))
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot })).toBe('niet-in-abonnement')
    expect(appStatus('netwerkkaart', { gebruik: 'organisatie', snapshot })).toBe('actief')
  })

  it('verlopen, in grace: actief (de app toont zelf de waarschuwing)', async () => {
    const snapshot = await lees(validClaims(), { now: at(T0 + 10 * DAY) })
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot })).toBe('actief')
  })

  it('verlopen, readonly: actief (de app start zelf in alleen-lezen)', async () => {
    const snapshot = await lees(validClaims(), { now: at(T0 + 30 * DAY) })
    expect(snapshot.claims).not.toBeNull()
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot })).toBe('actief')
  })

  it('ontbrekende token (B-39): actief', async () => {
    const snapshot = await lees(null)
    expect(snapshot).toEqual({ claims: null })
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot })).toBe('actief')
  })

  it('bestaande token zonder claim apps: de verificatie weigert ze → geen geldige token → actief', async () => {
    const { apps: _weg, ...zonderApps } = validClaims()
    void _weg
    const snapshot = await lees(zonderApps)
    expect(snapshot).toEqual({ claims: null })
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot })).toBe('actief')
  })

  it('een vervalste token (andere sleutel) zonder gezinsplan zet de tegel niet uit', async () => {
    const snapshot = await lees(validClaims({ apps: [] }), { signer: vreemd })
    expect(snapshot).toEqual({ claims: null })
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot })).toBe('actief')
  })

  it('een onverwachte snapshot (geen claims of kapotte apps) telt als geen geldige token', () => {
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot: undefined as never })).toBe('actief')
    expect(appStatus(GEZINSPLAN, { gebruik: 'organisatie', snapshot: { claims: { apps: 'gezinsplan' } } as never })).toBe('actief')
  })
})

describe('kopStatus: de licentiestate één keer in de kop', () => {
  it('gratis of geen keuze: niets', async () => {
    const snapshot = await lees(validClaims(), { now: at(T0 + 10 * DAY) })
    expect(kopStatus({ gebruik: 'gratis', snapshot, now: at(T0 + 10 * DAY) })).toBeNull()
    expect(kopStatus({ gebruik: null, snapshot, now: at(T0 + 10 * DAY) })).toBeNull()
  })

  it('active: niets', async () => {
    const snapshot = await lees(validClaims())
    expect(kopStatus({ gebruik: 'organisatie', snapshot, now: at(T0 + DAY) })).toBeNull()
  })

  it('grace: met de einddatum', async () => {
    const now = at(T0 + 10 * DAY)
    const snapshot = await lees(validClaims(), { now })
    expect(kopStatus({ gebruik: 'organisatie', snapshot, now })).toEqual({ state: 'grace', graceUntil: T0 + 21 * DAY })
  })

  it('readonly (verlopen)', async () => {
    const now = at(T0 + 30 * DAY)
    const snapshot = await lees(validClaims(), { now })
    expect(kopStatus({ gebruik: 'organisatie', snapshot, now })).toEqual({ state: 'readonly' })
  })

  it('organisatie zonder geldige token (B-39): readonly', () => {
    expect(kopStatus({ gebruik: 'organisatie', snapshot: { claims: null }, now: at(T0) })).toEqual({ state: 'readonly' })
  })

  it('geen enkele app uit de registry in de licentie: niets in de kop (de tegels zeggen het al)', async () => {
    const snapshot = await lees(validClaims({ apps: ['iets-anders'] }))
    expect(kopStatus({ gebruik: 'organisatie', snapshot, now: at(T0 + 30 * DAY) })).toBeNull()
  })
})

describe('leesLicentie: alleen lezen, nooit schrijven', () => {
  it('gratis of geen keuze: de token wordt niet eens gelezen', async () => {
    const storage = memoryStorage()
    const get = vi.spyOn(storage, 'getItem')
    expect(await leesLicentie({ gebruik: 'gratis', storage, jwks })).toEqual({ claims: null })
    expect(await leesLicentie({ gebruik: null, storage, jwks })).toEqual({ claims: null })
    expect(get).not.toHaveBeenCalled()
  })

  it('wist of herschrijft een ongeldige token niet: dat doet de app die de sessie bezit', async () => {
    const storage = memoryStorage()
    storage.setItem('binnenzak_license_token', 'kapot.kapot.kapot')
    const set = vi.spyOn(storage, 'setItem')
    const remove = vi.spyOn(storage, 'removeItem')
    expect(await leesLicentie({ gebruik: 'organisatie', storage, jwks, now: at(T0) })).toEqual({ claims: null })
    expect(set).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
    expect(storage.map.get('binnenzak_license_token')).toBe('kapot.kapot.kapot')
  })

  it('shared (geen opslag): geen token', async () => {
    expect(await leesLicentie({ gebruik: 'organisatie', storage: null, jwks })).toEqual({ claims: null })
  })

  it('geblokkeerde opslag: geen token, geen fout', async () => {
    const storage = memoryStorage({ failReads: true })
    expect(await leesLicentie({ gebruik: 'organisatie', storage, jwks })).toEqual({ claims: null })
  })

  it('zonder vertrouwde sleutels (de echte, nog lege jwks.json) is geen enkele token geldig', async () => {
    const storage = memoryStorage()
    storage.setItem('binnenzak_license_token', await signTestToken(validClaims(), key))
    expect(await leesLicentie({ gebruik: 'organisatie', storage, jwks: parseJwks({ keys: [] }), now: at(T0) })).toEqual({ claims: null })
  })

  it('doet geen netwerkverzoek', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    try {
      await lees(validClaims())
      await lees(null)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
