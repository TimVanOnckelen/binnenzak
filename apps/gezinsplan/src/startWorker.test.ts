import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { LICENSE_SHARED_KEY, type DevicePolicy } from '@binnenzak/core'
import { parseJwks, type TrustedJwks } from '@binnenzak/license'
import { DAY, T0, generateTestKey, jwksOf, signTestToken, validClaims, type TestKey } from '../../../packages/license/src/testkit'
import { startWorker, tokenLegtSharedOp } from './startWorker'

// Review #108 (ADR-0007, shell.md §7.4 en §4.5): Gezinsplan registreert de service worker pas als
// vaststaat dat de gecachete licentietoken geen `shared` oplegt, zoals de launcher (start.ts).
// Een tabblad dat rechtstreeks op /gezinsplan/ opent (bladwijzer, zonder launcher en zonder
// markering in sessionStorage) mag dus nooit een worker registreren als de token `shared` zegt.

const PERSONAL: DevicePolicy = { mode: 'personal', idleTimeoutMs: 900_000, source: 'default' }
const SHARED: DevicePolicy = { mode: 'shared', idleTimeoutMs: 900_000, source: 'organisatie-config' }
const TOKEN_KEY = 'binnenzak_license_token'

let key: TestKey
let vreemd: TestKey
let jwks: TrustedJwks
beforeAll(async () => {
  key = await generateTestKey('test-1')
  vreemd = await generateTestKey('test-1') // zelfde kid, andere sleutel: een vervalsing
  jwks = parseJwks(jwksOf(key))
})

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

const now = () => (T0 + DAY) * 1000
const container = () => ({ register: vi.fn(async () => ({ unregister: vi.fn(async () => true) })) })

async function zetToken(claims: Record<string, unknown>, signer: TestKey = key) {
  localStorage.setItem(TOKEN_KEY, await signTestToken(claims, signer))
}

describe('tokenLegtSharedOp', () => {
  it('een geldige token met deviceMode shared: ja', async () => {
    await zetToken(validClaims({ deviceMode: 'shared' }))
    expect(await tokenLegtSharedOp({ storage: localStorage, jwks, now })).toBe(true)
  })

  it('ook een verlopen token met shared telt (de strengere kant, zoals de launcher)', async () => {
    await zetToken(validClaims({ deviceMode: 'shared' }))
    expect(await tokenLegtSharedOp({ storage: localStorage, jwks, now: () => (T0 + 60 * DAY) * 1000 })).toBe(true)
  })

  it('een token met personal, geen token of een vervalste token: nee', async () => {
    expect(await tokenLegtSharedOp({ storage: localStorage, jwks, now })).toBe(false)
    await zetToken(validClaims({ deviceMode: 'personal' }))
    expect(await tokenLegtSharedOp({ storage: localStorage, jwks, now })).toBe(false)
    await zetToken(validClaims({ deviceMode: 'shared' }), vreemd)
    expect(await tokenLegtSharedOp({ storage: localStorage, jwks, now })).toBe(false)
  })

  it('leest alleen: de token blijft staan, ook als ze kapot is', async () => {
    localStorage.setItem(TOKEN_KEY, 'kapot')
    expect(await tokenLegtSharedOp({ storage: localStorage, jwks, now })).toBe(false)
    expect(localStorage.getItem(TOKEN_KEY)).toBe('kapot')
  })

  it('een localStorage die gooit: nee, zonder fout', async () => {
    const storage = {
      getItem: () => {
        throw new DOMException('x', 'SecurityError')
      },
    }
    expect(await tokenLegtSharedOp({ storage, jwks, now })).toBe(false)
  })
})

describe('startWorker', () => {
  it('personal zonder token die shared oplegt: registreert /sw.js', async () => {
    await zetToken(validClaims({ deviceMode: 'personal' }))
    const sw = container()
    expect(await startWorker({ policy: PERSONAL, serviceWorker: sw, localStorage, sessionStorage, jwks, now })).toBe(true)
    expect(sw.register).toHaveBeenCalledWith('/sw.js', { scope: '/' })
  })

  it('bladwijzer naar /gezinsplan/ met een token die shared oplegt: registreert nooit', async () => {
    await zetToken(validClaims({ deviceMode: 'shared' }))
    const sw = container()
    expect(await startWorker({ policy: PERSONAL, serviceWorker: sw, localStorage, sessionStorage, jwks, now })).toBe(false)
    expect(sw.register).not.toHaveBeenCalled()
  })

  it('in shared: registreert nooit, en leest de token niet eens', async () => {
    await zetToken(validClaims({ deviceMode: 'personal' }))
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const sw = container()
    expect(await startWorker({ policy: SHARED, serviceWorker: sw, localStorage, sessionStorage, jwks, now })).toBe(false)
    expect(sw.register).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalledWith(TOKEN_KEY)
    getItem.mockRestore()
  })

  it('de markering in sessionStorage verschijnt tijdens het verifiëren: registreert niet', async () => {
    const sw = container()
    const local = {
      getItem: (k: string) => {
        // Een ander tabblad escaleert terwijl deze pagina start.
        sessionStorage.setItem(LICENSE_SHARED_KEY, '1')
        return localStorage.getItem(k)
      },
    }
    expect(await startWorker({ policy: PERSONAL, serviceWorker: sw, localStorage: local, sessionStorage, jwks, now })).toBe(false)
    expect(sw.register).not.toHaveBeenCalled()
  })

  it('de markering verschijnt tijdens register(): de registratie wordt meteen opgeheven', async () => {
    const unregister = vi.fn(async () => true)
    const sw = {
      register: vi.fn(async () => {
        sessionStorage.setItem(LICENSE_SHARED_KEY, '1')
        return { unregister }
      }),
    }
    expect(await startWorker({ policy: PERSONAL, serviceWorker: sw, localStorage, sessionStorage, jwks, now })).toBe(false)
    expect(unregister).toHaveBeenCalledTimes(1)
  })
})
