import { beforeAll, describe, expect, it, vi } from 'vitest'
import { LICENSE_TOKEN_KEY, createLicenseCache } from './cache'
import { base64urlDecode, base64urlEncode } from './encoding'
import { parseJwks, type TrustedJwks } from './jwks'
import { createLicenseSession } from './session'
import { verifyLicenseToken } from './verify'
import { LicenseError } from './types'
import { DAY, T0, encodeSegment, generateTestKey, jwksOf, memoryStorage, segments, signTestToken, validClaims, type TestKey } from './testkit'

// Spec licentietoken §5.3, §5.4, §8 en §10.3-10.4: cache, ophalen en de sessieregel.

let A0: TestKey
let R1: TestKey
let jwks: TrustedJwks
beforeAll(async () => {
  ;[A0, R1] = await Promise.all([generateTestKey('bz-a0'), generateTestKey('bz-r1')])
  jwks = parseJwks(jwksOf(A0))
})

function clock(s: number) {
  let ms = s * 1000
  return { now: () => ms, set: (sec: number) => (ms = sec * 1000) }
}

const failingFetch = () => vi.fn(async (): Promise<string> => { throw new LicenseError('netwerk') })

/**
 * Vervalst de handtekening deterministisch: keert de eerste bit van de 64 bytes om en codeert
 * opnieuw. De handtekening verandert dus altijd, en de tekst blijft canoniek base64url.
 */
function forgeSignature(token: string): string {
  const [h, p, s] = segments(token)
  const bytes = base64urlDecode(s)
  bytes[0] ^= 0x80
  return `${h}.${p}.${base64urlEncode(bytes)}`
}

describe('createLicenseCache', () => {
  it('C1: bewaart in localStorage onder binnenzak_license_token', () => {
    const storage = memoryStorage()
    const cache = createLicenseCache(storage)
    cache.write('a.b.c')
    expect(LICENSE_TOKEN_KEY).toBe('binnenzak_license_token')
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe('a.b.c')
    expect(createLicenseCache(storage).read()).toBe('a.b.c')
    cache.clear()
    expect(storage.map.size).toBe(0)
    expect(cache.read()).toBeNull()
  })

  it('C2: zonder storage (modus shared) alleen in het geheugen', () => {
    const cache = createLicenseCache(null)
    cache.write('a.b.c')
    expect(cache.read()).toBe('a.b.c')
    expect(createLicenseCache(null).read()).toBeNull()
  })

  it('localStorage niet beschikbaar of vol: alleen in het geheugen, zonder te falen', () => {
    const full = createLicenseCache(memoryStorage({ failWrites: true }))
    expect(() => full.write('a.b.c')).not.toThrow()
    expect(full.read()).toBe('a.b.c')
    const blocked = createLicenseCache(memoryStorage({ failReads: true, failWrites: true }))
    expect(blocked.read()).toBeNull()
    expect(() => blocked.clear()).not.toThrow()
  })

  it('toMemoryOnly wist de bewaarde token en schrijft niet meer naar de opslag', () => {
    const storage = memoryStorage()
    const cache = createLicenseCache(storage)
    cache.write('a.b.c')
    cache.toMemoryOnly()
    expect(storage.map.size).toBe(0)
    expect(cache.read()).toBe('a.b.c')
    cache.write('d.e.f')
    expect(storage.map.size).toBe(0)
  })

  it('een waarde die geen string is of te lang is, telt als geen token', () => {
    const storage = memoryStorage()
    storage.map.set(LICENSE_TOKEN_KEY, 'x'.repeat(5000))
    expect(createLicenseCache(storage).read()).toBeNull()
  })
})

describe('createLicenseSession', () => {
  it('C1: personal: geldige token wordt bewaard en na een herstart opnieuw geverifieerd', async () => {
    const storage = memoryStorage()
    const c = clock(T0 + DAY)
    const token = await signTestToken(validClaims(), A0)
    const s1 = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: async () => token, now: c.now })
    expect((await s1.start()).status.state).toBe('readonly')
    expect((await s1.refresh()).status.state).toBe('active')
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe(token)

    // "Herstart" 6 dagen later, offline: de token uit de cache geldt nog (7 dagen offline).
    c.set(T0 + 6 * DAY)
    const s2 = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: failingFetch(), now: c.now })
    const snap = await s2.start()
    expect(snap.status.state).toBe('active')
    expect((await s2.refresh()).status.state).toBe('active')
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe(token)
  })

  it('C2: shared: na ophalen staat er niets in localStorage', async () => {
    const storage = memoryStorage()
    const token = await signTestToken(validClaims(), A0)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(null), fetchToken: async () => token, now: clock(T0).now })
    await session.start()
    expect((await session.refresh()).status.state).toBe('active')
    expect(storage.map.size).toBe(0)
  })

  it('C2: een token met deviceMode shared wordt niet bewaard, en een bewaarde token wordt gewist', async () => {
    const storage = memoryStorage()
    const token = await signTestToken(validClaims({ deviceMode: 'shared' }), A0)
    storage.map.set(LICENSE_TOKEN_KEY, token)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: async () => token, now: clock(T0).now })
    expect((await session.start()).status.claims?.deviceMode).toBe('shared')
    expect(storage.map.size).toBe(0)
    await session.refresh()
    expect(storage.map.size).toBe(0)
  })

  it('deviceMode: een token zonder shared geeft personal, zonder geldige token null', async () => {
    const token = await signTestToken(validClaims(), A0)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(memoryStorage()), fetchToken: async () => token, now: clock(T0).now })
    expect((await session.start()).deviceMode).toBeNull()
    expect((await session.refresh()).deviceMode).toBe('personal')
  })

  it('deviceMode: een vernieuwing met shared maakt de modus meteen strenger, ook als de sessieregel de status vasthoudt', async () => {
    const storage = memoryStorage()
    const c = clock(T0 + DAY)
    storage.map.set(LICENSE_TOKEN_KEY, await signTestToken(validClaims(), A0))
    // Strengere status (meteen in gratie) én shared: de status blijft active, de modus niet.
    const sharedEnded = await signTestToken(
      validClaims({ iat: T0 + DAY, exp: T0 + DAY - 60, graceUntil: T0 + DAY + 13 * DAY, deviceMode: 'shared' }),
      A0,
    )
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: async () => sharedEnded, now: c.now })
    const seen: Array<string | null> = []
    session.subscribe((s) => seen.push(s.deviceMode))
    expect((await session.start()).deviceMode).toBe('personal')
    const snap = await session.refresh()
    expect(snap.status.state).toBe('active')
    expect(snap.deviceMode).toBe('shared')
    expect(seen).toEqual(['personal', 'shared'])
    expect(storage.map.size).toBe(0)
  })

  it('deviceMode: eenmaal shared, maakt een latere token met personal het niet losser', async () => {
    const storage = memoryStorage()
    const tokens = [await signTestToken(validClaims({ deviceMode: 'shared' }), A0), await signTestToken(validClaims(), A0)]
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: async () => tokens.shift()!, now: clock(T0).now })
    await session.start()
    expect((await session.refresh()).deviceMode).toBe('shared')
    expect((await session.refresh()).deviceMode).toBe('shared')
    // Ook de personal-token komt niet in localStorage: de cache bleef in het geheugen.
    expect(storage.map.size).toBe(0)
    // Ook een nieuwe start van dezelfde sessie laat de modus staan.
    expect((await session.start()).deviceMode).toBe('shared')
  })

  it('restrictToMemory: wist de bewaarde token en bewaart daarna niets meer', async () => {
    const storage = memoryStorage()
    const token = await signTestToken(validClaims(), A0)
    storage.map.set(LICENSE_TOKEN_KEY, token)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: async () => token, now: clock(T0).now })
    expect((await session.start()).status.state).toBe('active')
    session.restrictToMemory()
    expect(storage.map.size).toBe(0)
    expect((await session.refresh()).status.state).toBe('active')
    expect(storage.map.size).toBe(0)
  })

  it('C3: een gemanipuleerde token in localStorage wordt geweigerd, de cache gewist, readonly zonder netwerk', async () => {
    const storage = memoryStorage()
    const [h, , s] = segments(await signTestToken(validClaims(), A0))
    const forged = `${h}.${encodeSegment(validClaims({ exp: T0 + 6 * DAY }))}.${s}`
    storage.map.set(LICENSE_TOKEN_KEY, forged)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: failingFetch(), now: clock(T0).now })
    const start = await session.start()
    expect(start.status).toEqual({ state: 'readonly', claims: null, reason: 'geen-token' })
    expect(start.lastError).toBe('ongeldige-handtekening')
    expect(storage.map.size).toBe(0)
    expect((await session.refresh()).status.state).toBe('readonly')
  })

  it('C3: een gecachete token met een kid die na een update niet meer vertrouwd is, wordt gewist', async () => {
    const storage = memoryStorage()
    storage.map.set(LICENSE_TOKEN_KEY, await signTestToken(validClaims(), R1))
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: failingFetch(), now: clock(T0).now })
    expect((await session.start()).status.state).toBe('readonly')
    expect(storage.map.size).toBe(0)
  })

  it('C6: netwerkfout: de gecachete token blijft geldig, zonder fout naar boven', async () => {
    const storage = memoryStorage()
    const token = await signTestToken(validClaims(), A0)
    storage.map.set(LICENSE_TOKEN_KEY, token)
    const fetchToken = failingFetch()
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken, now: clock(T0 + DAY).now })
    await session.start()
    const snap = await session.refresh()
    expect(fetchToken).toHaveBeenCalled()
    expect(snap.status.state).toBe('active')
    expect(snap.lastError).toBe('netwerk')
    expect(snap.refreshFailed).toBe(true)
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe(token)
  })

  it('401/403 bij vernieuwen: de gecachete token blijft tot ze vanzelf verloopt', async () => {
    const storage = memoryStorage()
    const token = await signTestToken(validClaims(), A0)
    storage.map.set(LICENSE_TOKEN_KEY, token)
    const session = createLicenseSession({
      app: 'gezinsplan', jwks, cache: createLicenseCache(storage), now: clock(T0 + DAY).now,
      fetchToken: async () => { throw new LicenseError('server-weigert') },
    })
    await session.start()
    expect((await session.refresh()).status.state).toBe('active')
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe(token)
  })

  it('een opgehaalde token die de verificatie niet doorstaat, vervangt de cache niet', async () => {
    const storage = memoryStorage()
    const token = await signTestToken(validClaims(), A0)
    storage.map.set(LICENSE_TOKEN_KEY, token)
    const session = createLicenseSession({
      app: 'gezinsplan', jwks, cache: createLicenseCache(storage), now: clock(T0 + DAY).now,
      fetchToken: async () => forgeSignature(token),
    })
    await session.start()
    const snap = await session.refresh()
    expect(snap.lastError).toBe('ongeldige-handtekening')
    expect(snap.updateNeeded).toBe(false)
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe(token)
  })

  it('R3: vernieuwing met een onbekende kid: cache blijft, state uit de A0-token, vlag update nodig', async () => {
    const storage = memoryStorage()
    const old = await signTestToken(validClaims(), A0)
    storage.map.set(LICENSE_TOKEN_KEY, old)
    const c = clock(T0 + 8 * DAY)
    const session = createLicenseSession({
      app: 'gezinsplan', jwks, cache: createLicenseCache(storage), now: c.now,
      fetchToken: async () => signTestToken(validClaims({ iat: T0 + 8 * DAY, exp: T0 + 15 * DAY, graceUntil: T0 + 29 * DAY }), R1),
    })
    expect((await session.start()).status.state).toBe('grace')
    const snap = await session.refresh()
    expect(snap.updateNeeded).toBe(true)
    expect(snap.lastError).toBe('onbekende-sleutel')
    expect(snap.status.state).toBe('grace')
    expect(snap.status.claims?.exp).toBe(T0 + 7 * DAY)
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe(old)
  })

  it('C7: sessie in grace, de klok gaat voorbij graceUntil: state blijft grace tot de herstart', async () => {
    const storage = memoryStorage()
    storage.map.set(LICENSE_TOKEN_KEY, await signTestToken(validClaims(), A0))
    const c = clock(T0 + 20 * DAY)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: failingFetch(), now: c.now })
    expect((await session.start()).status.state).toBe('grace')
    c.set(T0 + 22 * DAY)
    expect(session.snapshot().status.state).toBe('grace')
    expect((await session.refresh()).status.state).toBe('grace')
    // Bij de volgende start geldt de strengere state.
    const restart = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: failingFetch(), now: c.now })
    expect((await restart.start()).status).toMatchObject({ state: 'readonly', reason: 'verlopen' })
  })

  it('C7: een vernieuwing die een strengere token geeft, bewaart die voor de volgende start maar verandert de sessie niet', async () => {
    const storage = memoryStorage()
    storage.map.set(LICENSE_TOKEN_KEY, await signTestToken(validClaims(), A0))
    const c = clock(T0 + DAY)
    // Abonnement afgelopen: de API geeft een token die meteen in gratie start (spec §4.4).
    const ended = await signTestToken(validClaims({ iat: T0 + DAY, exp: T0 + DAY - 60, graceUntil: T0 + DAY + 13 * DAY }), A0)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: async () => ended, now: c.now })
    expect((await session.start()).status.state).toBe('active')
    expect((await session.refresh()).status.state).toBe('active')
    expect(storage.map.get(LICENSE_TOKEN_KEY)).toBe(ended)
    const restart = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: failingFetch(), now: c.now })
    expect((await restart.start()).status.state).toBe('grace')
  })

  it('C8: sessie in readonly, vernieuwing lukt: active zonder herstart', async () => {
    const c = clock(T0 + DAY)
    const fresh = await signTestToken(validClaims({ iat: T0 + DAY, exp: T0 + 8 * DAY, graceUntil: T0 + 22 * DAY }), A0)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(memoryStorage()), fetchToken: async () => fresh, now: c.now })
    expect((await session.start()).status.state).toBe('readonly')
    const snap = await session.refresh()
    expect(snap.status.state).toBe('active')
    expect(snap.lastError).toBeNull()
    expect(snap.refreshFailed).toBe(false)
  })

  it('C8: grace wordt active na een geslaagde vernieuwing', async () => {
    const storage = memoryStorage()
    storage.map.set(LICENSE_TOKEN_KEY, await signTestToken(validClaims(), A0))
    const c = clock(T0 + 10 * DAY)
    const fresh = await signTestToken(validClaims({ iat: T0 + 10 * DAY, exp: T0 + 17 * DAY, graceUntil: T0 + 31 * DAY }), A0)
    const session = createLicenseSession({ app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: async () => fresh, now: c.now })
    expect((await session.start()).status.state).toBe('grace')
    expect((await session.refresh()).status.state).toBe('active')
  })

  it('andere gebruiker: een gecachete token van iemand anders telt niet', async () => {
    const storage = memoryStorage()
    storage.map.set(LICENSE_TOKEN_KEY, await signTestToken(validClaims(), A0))
    const session = createLicenseSession({
      app: 'gezinsplan', jwks, cache: createLicenseCache(storage), fetchToken: failingFetch(), now: clock(T0).now,
      expected: { sub: 'tweede-persoon' },
    })
    const snap = await session.start()
    expect(snap.status.state).toBe('readonly')
    expect(snap.lastError).toBe('andere-gebruiker')
    expect(storage.map.size).toBe(0)
  })

  it('verwittigt luisteraars bij elke wijziging, en vernieuwingen lopen na elkaar', async () => {
    const c = clock(T0 + DAY)
    let calls = 0
    const session = createLicenseSession({
      app: 'gezinsplan', jwks, cache: createLicenseCache(null), now: c.now,
      fetchToken: async () => {
        calls++
        return signTestToken(validClaims({ iat: T0 + DAY, exp: T0 + 8 * DAY, graceUntil: T0 + 22 * DAY }), A0)
      },
    })
    const seen: string[] = []
    const off = session.subscribe((s) => seen.push(s.status.state))
    await session.start()
    await Promise.all([session.refresh(), session.refresh()])
    off()
    await session.refresh()
    expect(calls).toBe(3)
    expect(seen[0]).toBe('readonly')
    expect(seen).toContain('active')
    expect(seen.length).toBe(3)
  })
})

describe('forgeSignature (testhulp)', () => {
  it('2000 tokens: de vervalsing wijzigt altijd de handtekening en faalt altijd op de handtekening', async () => {
    for (let i = 0; i < 2000; i++) {
      const token = await signTestToken(validClaims({ iat: T0 + i }), A0)
      const forged = forgeSignature(token)
      expect(forged).not.toBe(token)
      expect(segments(forged)[2]).not.toBe(segments(token)[2])
      await expect(verifyLicenseToken(forged, { jwks, now: clock(T0).now })).rejects.toMatchObject({ code: 'ongeldige-handtekening' })
    }
  })
})
