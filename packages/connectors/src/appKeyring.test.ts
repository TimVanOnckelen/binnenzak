// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CryptoError, RECENT_DATABASE, createRecentStore, keyDatabaseName } from '@binnenzak/core'
import { fakeAuthenticator, inPageRealm } from '../../core/src/crypto/passkey.testkit'
import { expectNothingStored, watchIndexedDb } from '../../core/src/testkit'
import { createAppKeyring, passkeyUserName } from './appKeyring'
import { databaseName } from './indexeddb'

// #172: verhuisd uit Gezinsplan (keyring.ts). Spec versleuteling.md §3.3, §11 punt 13, ADR-0004.
// Alleen fictieve gegevens.
// Na de review van #172 is `passkeyUserName` geen optie meer (de naam volgt uit de app-ID); de
// tests hieronder geven die optie daarom niet meer mee. De verwachte naam is ongewijzigd.

const APP = 'testapp'
const PLAN = '{"plan":"Fictief kind Sam"}'
const FLAG = 'binnenzak_testapp_passkey_uit'
const ID = '00000000-0000-4000-8000-000000000172'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  sessionStorage.clear()
  localStorage.clear()
})

async function code(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof CryptoError) return e.code
    throw e
  }
  return 'geen fout'
}

describe('createAppKeyring', () => {
  it('opent niets bij het aanmaken (lui), ook geen WebAuthn', async () => {
    const watched = watchIndexedDb()
    const a = fakeAuthenticator()
    createAppKeyring({ app: APP, webauthn: a.env })
    await expectNothingStored(watched, [localStorage, sessionStorage])
    expect(a.calls).toEqual({ create: 0, get: 0, signal: 0 })
  })

  it('zonder passkey: niet vergrendeld, bewaren en lezen gaat versleuteld onder de app-ID', async () => {
    const watched = watchIndexedDb()
    const k = createAppKeyring({ app: APP, webauthn: null })
    expect(await k.isLocked()).toBe(false)
    await k.store.saveAtomic(PLAN, { id: ID, name: APP }, { meta: { current: ID } })
    expect((await k.store.open({ connector: 'indexeddb', id: ID, name: APP, etag: '' })).text).toBe(PLAN)
    expect([...new Set(watched.opened)].sort()).toEqual([databaseName(APP), keyDatabaseName(APP)].sort())
    expect(await k.passkeyIsOn()).toBe(false)
    expect(await k.canUsePasskey()).toBe(false)
    expect(await code(k.registerForUnlock())).toBe('prf-niet-beschikbaar')
    expect(await code(k.unlock())).toBe('prf-niet-beschikbaar')
  })

  it('passkey aan: een nieuwe start is vergrendeld en opent pas na ontgrendelen met dezelfde passkey', async () => {
    const watched = watchIndexedDb()
    // inPageRealm: anders opent in jsdom elke passkey (zie passkey.testkit.ts).
    const a = fakeAuthenticator({ prfOnCreate: false })
    const env = inPageRealm(a.env)
    const k1 = createAppKeyring({ app: APP, webauthn: env })
    await k1.store.saveAtomic(PLAN, { id: ID, name: APP }, { meta: { current: ID } })
    const reg = await k1.registerForUnlock()
    expect(reg.prf ?? null).toBeNull()
    await k1.turnOnPasskey(await k1.confirmPasskey(reg))
    expect(await k1.passkeyIsOn()).toBe(true)

    const k2 = createAppKeyring({ app: APP, webauthn: env, indexedDB: watched.factory })
    expect(await k2.isLocked()).toBe(true)
    // Een andere passkey opent niets.
    const other = createAppKeyring({ app: APP, webauthn: inPageRealm(fakeAuthenticator().env), indexedDB: watched.factory })
    expect(await code(other.unlock())).toBe('passkey-past-niet')
    expect(await other.isLocked()).toBe(true)
    await k2.unlock()
    expect(await k2.isLocked()).toBe(false)
    expect((await k2.store.open({ connector: 'indexeddb', id: ID, name: APP, etag: '' })).text).toBe(PLAN)
  }, 20_000)

  it('de passkey draagt alleen de vaste naam, nooit iets van de gebruiker', async () => {
    watchIndexedDb()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const create = vi.spyOn(a.env.credentials, 'create')
    const k = createAppKeyring({ app: APP, webauthn: a.env })
    await k.registerForUnlock()
    const user = (create.mock.calls[0][0] as CredentialCreationOptions).publicKey!.user
    expect(user.name).toBe('Testapp op dit toestel')
    expect(user.displayName).toBe('Testapp op dit toestel')
  })

  it('forgetEverything wist records, sleutel en recente lijst, zet de vlag op 1 en meldt de passkey', async () => {
    const watched = watchIndexedDb()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const k = createAppKeyring({ app: APP, webauthn: a.env })
    await k.store.saveAtomic(PLAN, { id: ID, name: APP }, { meta: { current: ID } })
    await k.turnOnPasskey(await k.confirmPasskey(await k.registerForUnlock()))
    const recent = createRecentStore({ app: APP, mode: () => 'personal' })
    await recent.add({ kind: 'indexeddb', key: ID })
    expect(await k.passkeysBeforeWipe()).toHaveLength(1)

    await k.forgetEverything({ passkeyOffFlag: FLAG })
    expect(sessionStorage.getItem(FLAG)).toBe('1')
    expect(a.calls.signal).toBe(1)
    expect(await recent.list()).toEqual([])
    recent.close()
    expect(await k.passkeyIsOn()).toBe(false)
    expect(await k.store.list()).toEqual([])
    expect(watched.opened).toContain(RECENT_DATABASE)
  })

  it('een fout bij het wissen van de recente lijst gaat naar de log als vaste bewerking en foutnaam', async () => {
    const watched = watchIndexedDb()
    const open = watched.factory.open
    watched.factory.open = ((name: string, version?: number) => {
      if (name === RECENT_DATABASE) throw new DOMException(`stuk: ${PLAN}`, 'UnknownError')
      return open(name, version)
    }) as IDBFactory['open']
    const log = vi.fn()
    const k = createAppKeyring({ app: APP, webauthn: null, log })
    await k.forgetEverything({ passkeyOffFlag: FLAG })
    expect(log).toHaveBeenCalledTimes(1)
    const [op, name] = log.mock.calls[0]
    expect(op).toBe('recent-wissen')
    expect(name).not.toContain('Sam')
    expect(JSON.stringify(log.mock.calls)).not.toContain('Fictief')
  })

  it('passkeysBeforeWipe geeft null als de sleutel niet te lezen is (liever te veel waarschuwen)', async () => {
    watchIndexedDb()
    const k = createAppKeyring({ app: APP, webauthn: null })
    vi.spyOn(k.source.keys, 'get').mockRejectedValue(new Error('stuk'))
    expect(await k.passkeysBeforeWipe()).toBeNull()
  })

  // Reviewbevinding #172 (ADR-0004, §3.4): de naam van de passkey wordt gesynchroniseerd naar
  // wachtwoordmanagers en is zichtbaar op een gedeeld toestel. Geen vrije tekst dus.
  it('leidt de naam van de passkey af van de app-ID, zonder vrije tekst', () => {
    expect(passkeyUserName('gezinsplan')).toBe('Gezinsplan op dit toestel')
    expect(passkeyUserName('signaleringsplan')).toBe('Signaleringsplan op dit toestel')
    expect(passkeyUserName('testapp')).toBe('Testapp op dit toestel')
  })

  it.each([
    ['een naam met spaties', 'Signaleringsplan van Jan Peeters'],
    ['een e-mailadres', 'jan@voorbeeld.be'],
    ['hoofdletters', 'Gezinsplan'],
    ['leeg', ''],
    ['te lang', 'a'.repeat(33)],
    ['een cijfer vooraan', '1app'],
  ])('weigert een app-ID met %s', (_naam, app) => {
    expect(() => passkeyUserName(app)).toThrow(TypeError)
    expect(() => createAppKeyring({ app, webauthn: null })).toThrow(TypeError)
  })

  it('weigert een eigen passkeyUserName, ook als iemand het type omzeilt', () => {
    const opts = { app: APP, webauthn: null, passkeyUserName: 'Testapp van Fictief kind Sam' }
    expect(() => createAppKeyring(opts as Parameters<typeof createAppKeyring>[0])).toThrow(TypeError)
  })
})
