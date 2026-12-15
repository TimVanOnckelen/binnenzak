import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { LICENSE_SHARED_KEY, RECENT_DATABASE, createSettingsStore, type DevicePolicy } from '@binnenzak/core'
import { parseJwks, type TrustedJwks } from '@binnenzak/license'
import { DAY, T0, generateTestKey, jwksOf, signTestToken, validClaims, type TestKey } from '../../../packages/license/src/testkit'
import { createModeSource, escalateShell, readShellPolicy, shellWipeDeps } from './policy'
import { escaleerBijStart, leesStart } from './start'

// #107, ADR-0007, shell.md §4.5 ("shared wint altijd"): een geldige gecachete token met
// `deviceMode: shared` zet de shell bij de start in `shared` en wist, zoals een escalatie.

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
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

const at = (sec: number) => () => sec * 1000

async function maakDb(factory: IDBFactory, name: string) {
  await new Promise<void>((resolve) => {
    const req = factory.open(name)
    req.onsuccess = () => {
      req.result.close()
      resolve()
    }
  })
}

interface Opzet {
  policy?: DevicePolicy
  gebruik?: 'gratis' | 'organisatie' | null
  claims?: Record<string, unknown> | null
  signer?: TestKey
  now?: () => number
}

async function opzet({ policy = PERSONAL, gebruik = 'organisatie', claims = validClaims(), signer, now = at(T0 + DAY) }: Opzet = {}) {
  if (gebruik) localStorage.setItem('binnenzak_gebruik', gebruik)
  if (claims) localStorage.setItem(TOKEN_KEY, await signTestToken(claims, signer ?? key))
  localStorage.setItem('binnenzak_thema', 'donker')
  const factory = new IDBFactory()
  await maakDb(factory, RECENT_DATABASE)
  await maakDb(factory, 'binnenzak-gezinsplan')
  const modeSource = createModeSource(policy.mode)
  const settings = createSettingsStore({ mode: modeSource.get, storage: () => localStorage })
  const lees = () => leesStart({ policy, modeSource, settings, indexedDB: factory, localStorage, jwks, now })
  return { factory, modeSource, settings, lees }
}

/** Een momentopname van localStorage, om te bewijzen dat de start er niets in schrijft. */
const inhoud = () => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))

describe('leesStart: deviceMode uit de gecachete token', () => {
  it('geldige token met shared: de shell gaat meteen naar shared en schrijft niets in localStorage', async () => {
    const { modeSource, lees } = await opzet({ claims: validClaims({ deviceMode: 'shared' }) })
    const voor = inhoud()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const start = await lees()
    expect(start).toEqual({ kind: 'escaleren' })
    expect(modeSource.get()).toBe('shared')
    // Ook geen "gratis" door B-48 (er staat een app-database): niets mag nog blijvend geschreven worden.
    expect(setItem).not.toHaveBeenCalled()
    expect(inhoud()).toEqual(voor)
  })

  it('geldige token met shared, daarna escaleerBijStart: alles gewist, markering gezet, herladen', async () => {
    const { factory, lees } = await opzet({ claims: validClaims({ deviceMode: 'shared' }) })
    expect(await lees()).toEqual({ kind: 'escaleren' })
    const announce = vi.fn()
    const reload = vi.fn()
    await escaleerBijStart({
      announce,
      escalate: () => escalateShell({ ...shellWipeDeps(false), indexedDB: factory, caches: undefined }),
      reload,
    })
    expect(announce).toHaveBeenCalledTimes(1)
    expect(localStorage.length).toBe(0)
    expect(await factory.databases()).toEqual([])
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBe('1')
    expect(reload).toHaveBeenCalledTimes(1)
    // Na herladen start de shell in shared (en wist ze bij de start opnieuw, fail closed).
    expect(readShellPolicy(null).mode).toBe('shared')
  })

  it('ook een verlopen maar echte token met shared escaleert: de modus gaat over het toestel, niet over de licentie', async () => {
    const { modeSource, lees } = await opzet({ claims: validClaims({ deviceMode: 'shared' }), now: at(T0 + 60 * DAY) })
    expect(await lees()).toEqual({ kind: 'escaleren' })
    expect(modeSource.get()).toBe('shared')
  })

  it('token met personal: niets verandert', async () => {
    const { modeSource, factory, lees } = await opzet({ claims: validClaims({ deviceMode: 'personal' }) })
    const voor = inhoud()
    const start = await lees()
    expect(start.kind).toBe('launcher')
    if (start.kind !== 'launcher') return
    expect(start.licentie.claims?.deviceMode).toBe('personal')
    expect(start.appData).toBe(true)
    expect(modeSource.get()).toBe('personal')
    expect(inhoud()).toEqual(voor)
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBeNull()
    expect((await factory.databases()).map((d) => d.name).sort()).toEqual([RECENT_DATABASE, 'binnenzak-gezinsplan'].sort())
  })

  it('een vervalste token met shared telt niet: geen geldige token, geen escalatie', async () => {
    const { modeSource, lees } = await opzet({ claims: validClaims({ deviceMode: 'shared' }), signer: vreemd })
    const start = await lees()
    expect(start).toMatchObject({ kind: 'launcher', licentie: { claims: null } })
    expect(modeSource.get()).toBe('personal')
  })

  it('gratis (B-10): de token wordt niet gelezen, dus ook geen escalatie', async () => {
    const { modeSource, lees } = await opzet({ gebruik: 'gratis', claims: validClaims({ deviceMode: 'shared' }) })
    expect((await lees()).kind).toBe('launcher')
    expect(modeSource.get()).toBe('personal')
  })

  it('al shared door de build: geen tweede escalatie, en de token wordt niet gelezen', async () => {
    const { modeSource, lees } = await opzet({ policy: SHARED, claims: validClaims({ deviceMode: 'shared' }) })
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const start = await lees()
    expect(start).toMatchObject({ kind: 'launcher', licentie: { claims: null } })
    expect(getItem).not.toHaveBeenCalledWith(TOKEN_KEY)
    expect(modeSource.get()).toBe('shared')
  })

  it('zonder token en met een app-database: gratis zoals voorheen (B-48)', async () => {
    const { settings, lees } = await opzet({ gebruik: null, claims: null })
    const start = await lees()
    expect(start).toMatchObject({ kind: 'launcher', appData: true })
    expect(settings.get('gebruik')).toBe('gratis')
  })
})

describe('escaleerBijStart', () => {
  it('herlaadt ook als het wissen faalt: het geheugen moet weg (fail closed)', async () => {
    const reload = vi.fn()
    await escaleerBijStart({ announce: () => {}, escalate: () => Promise.reject(new Error('stuk')), reload })
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('herlaadt ook als het bericht naar de andere tabbladen faalt', async () => {
    const reload = vi.fn()
    const escalate = vi.fn(async () => ({ ok: true, failed: [] }))
    await escaleerBijStart({
      announce: () => {
        throw new Error('geen kanaal')
      },
      escalate,
      reload,
    })
    expect(escalate).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
