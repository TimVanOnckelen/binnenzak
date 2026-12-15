import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import {
  CryptoError,
  RECENT_DATABASE,
  createKeySource,
  createRecentStore,
  createKeyStore,
  decryptRecord,
  encryptRecord,
  disablePasskey,
  enablePasskey,
  evaluatePrf,
  forgetPasskeyCredentials,
  passkeyCredentialIds,
  passkeyEnabled,
  recordAadForBackup,
  recordAadForDocument,
  registerPasskey,
  unlockWithPasskey,
  type KeySource,
  type KeyStore,
} from '@binnenzak/core'
import { fakeAuthenticator } from '../../core/src/crypto/passkey.testkit'
import { DEK_ID_KEY, createEncryptedStore, type EncryptedLocalStore } from './encrypted'
import { createIndexedDbConnector } from './indexeddb'

// Spec docs/specs/versleuteling.md §3.3 en §8.1 punten 9, 11 en 12. Alleen fictieve gegevens.

const APP = 'gezinsplan'
const PLAN = '{"plan":"Fictief kind"}'

/** Een "toestel" met één nep-IndexedDB; elke `tab()` is een nieuwe start. */
function device() {
  const factory = new IDBFactory()
  const tab = (wrapKeys?: (k: KeyStore) => KeyStore) => {
    const raw = createIndexedDbConnector({ app: APP, indexedDB: factory })
    const ks = createKeyStore({ app: APP, indexedDB: factory })
    const source = createKeySource(wrapKeys ? wrapKeys(ks) : ks)
    const store = createEncryptedStore(raw, { app: APP, keys: source })
    return { raw, source, store }
  }
  return { factory, tab }
}

async function code(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    if (e instanceof CryptoError) return e.code
    throw e
  }
  return 'geen fout'
}

/** Registreren zoals de UI: met een tweede bevestiging als create geen PRF-uitvoer gaf. */
async function register(env: ReturnType<typeof fakeAuthenticator>['env']) {
  const reg = await registerPasskey(env, 'Gezinsplan op dit toestel')
  const prf = reg.prf ?? (await evaluatePrf(env, reg.credentialId, reg.prfSalt))
  return { ...reg, prf }
}

async function enable(t: { source: KeySource; store: EncryptedLocalStore }, env: ReturnType<typeof fakeAuthenticator>['env']) {
  await enablePasskey({ source: t.source, store: t.store, app: APP, registration: await register(env) })
}

const planRef = { connector: 'indexeddb' as const, id: 'plan', name: 'g', etag: '' }

describe('passkey aanzetten, ontgrendelen en uitzetten', () => {
  it('test 9: aanzetten versleutelt alles opnieuw met een nieuwe DEK; ontgrendelen werkt alleen met dezelfde passkey', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: false })
    const t1 = d.tab()
    await t1.store.saveAtomic(PLAN, { id: 'plan', name: 'g' }, { meta: { current: 'plan' }, backups: [{ text: 'kopie', reason: 'r' }] })
    const oldKey = t1.source.current()!
    await enable(t1, a.env)

    // De oude DEK opent geen enkel record meer.
    const rawText = (await t1.raw.open(planRef)).text
    await expect(decryptRecord(oldKey.key, rawText, recordAadForDocument(APP, 'plan'))).rejects.toThrow()
    // Dit tabblad werkt gewoon verder.
    expect((await t1.store.open(planRef)).text).toBe(PLAN)
    await t1.store.save('{"plan":2}', { ref: (await t1.store.list())[0], ifMatch: (await t1.store.list())[0].etag })

    // De sleutelopslag bevat geen CryptoKey meer, alleen een omhulde DEK.
    const rec = await createKeyStore({ app: APP, indexedDB: d.factory }).get('dek')
    expect(rec?.mode).toBe('passkey')
    expect('key' in rec!).toBe(false)
    expect(await createKeyStore({ app: APP, indexedDB: d.factory }).get('dek-nieuw')).toBeUndefined()

    // Een nieuwe start is vergrendeld.
    const t2 = d.tab()
    expect(await code(t2.store.list())).toBe('vergrendeld')
    // Een andere passkey past niet.
    expect(await code(unlockWithPasskey({ source: t2.source, env: fakeAuthenticator().env, app: APP, recordsDekId: await t2.store.recordsDekId() }))).toBe('passkey-past-niet')
    // Dezelfde passkey wel.
    await unlockWithPasskey({ source: t2.source, env: a.env, app: APP, recordsDekId: await t2.store.recordsDekId() })
    expect((await t2.store.open(planRef)).text).toBe('{"plan":2}')
    expect((await t2.store.listBackups()).map((b) => b.text)).toEqual(['kopie'])
  })

  it('test 12: uitzetten bewaart weer een niet-exporteerbare CryptoKey; alle records openen zonder passkey', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    await enable(t1, a.env)
    expect(await passkeyEnabled(t1.source)).toBe(true)
    await disablePasskey(t1.source)
    expect(await passkeyEnabled(t1.source)).toBe(false)
    const rec = await createKeyStore({ app: APP, indexedDB: d.factory }).get('dek')
    expect(rec?.mode).toBe('toestel')
    const key = (rec as { key: CryptoKey }).key
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
    const t2 = d.tab()
    expect((await t2.store.open(planRef)).text).toBe(PLAN)
  })

  it('een tabblad met de oude DEK kan na het aanzetten niet meer schrijven (geen onleesbaar record)', async () => {
    const d = device()
    const t1 = d.tab()
    const ref = await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    const t2 = d.tab()
    expect((await t2.store.open(ref)).text).toBe(PLAN)
    await enable(t1, fakeAuthenticator({ prfOnCreate: true }).env)
    // t2 heeft nog de oude DEK in het geheugen: schrijven geeft een conflict, niets onleesbaars.
    const e = await t2.store.save('{"oud":1}', { ref, ifMatch: ref.etag }).catch((x: unknown) => x)
    expect((e as Error).name).toBe('ConflictError')
    await expect(t2.store.saveAtomic('{"x":1}', { id: 'ander', name: 'g' }, {})).rejects.toMatchObject({ name: 'ConflictError' })
    expect((await t1.store.open(ref)).text).toBe(PLAN)
  })
})

describe('een onleesbaar record bij het aanzetten (review van #12, spec §11 punt 4)', () => {
  /** Tekst die eruitziet als een record van ons, maar met een sleutel die hier niet bestaat. */
  async function foreignCipher(aad: string) {
    const other = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    return encryptRecord(other, 'MARKER-onleesbaar', aad)
  }

  it('een onleesbare back-up blijft ongewijzigd staan, en de passkey gaat toch aan', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    await t1.store.saveAtomic(PLAN, { id: 'plan', name: 'g' }, { backups: [{ text: 'kopie', reason: 'r' }] })
    const foreign = await foreignCipher(recordAadForBackup(APP))
    // Rechtstreeks in de opslag: zo'n back-up kan de app zelf niet maken.
    await t1.raw.commit({ backups: [{ text: foreign, reason: 'r' }] })

    await enable(t1, a.env)
    expect(await passkeyEnabled(t1.source)).toBe(true)
    // Niets verwijderd: de onleesbare back-up staat er nog, byte voor byte.
    const raw = await t1.raw.listBackups()
    expect(raw).toHaveLength(2)
    expect(raw.map((b) => b.text)).toContain(foreign)
    // De rest staat op de nieuwe DEK en opent na het ontgrendelen.
    const t2 = d.tab()
    await unlockWithPasskey({ source: t2.source, env: a.env, app: APP, recordsDekId: await t2.store.recordsDekId() })
    expect((await t2.store.open(planRef)).text).toBe(PLAN)
    const backups = (await t2.store.listBackups()).map((b) => b.text)
    expect(backups).toContain('kopie')
    // De onleesbare blijft zichtbaar als ciphertext (punt 4), niet stil verdwenen.
    expect(backups).toContain(foreign)
  })

  it('een onleesbaar document blijft een fout: sleutel-kwijt, en niets veranderd', async () => {
    const d = device()
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    const dekBefore = await t1.store.recordsDekId()
    await t1.raw.save(await foreignCipher(recordAadForDocument(APP, 'ander')), { id: 'ander', name: 'g' })
    expect(await code(enable(t1, fakeAuthenticator({ prfOnCreate: true }).env))).toBe('sleutel-kwijt')
    expect(await passkeyEnabled(t1.source)).toBe(false)
    expect(await t1.store.recordsDekId()).toBe(dekBefore)
    expect((await t1.store.open(planRef)).text).toBe(PLAN)
  })
})

describe('wissen met de passkey aan (spec §11 punt 13, review van #12)', () => {
  // Waarom deze tests: wissen neemt de DEK mee, ook het passkey-record. De volgende schrijfactie
  // maakt dan een toestel-DEK (laag 1). Dat mag, maar niet stil: de UI moet vooraf weten dat er
  // een passkey was, om het te zeggen (ADR-0004, B-04).
  it('vóór het wissen kent de UI de passkey; na het wissen staat ze uit en schrijft de app onder laag 1', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    await enable(t1, a.env)
    const ids = await passkeyCredentialIds(t1.source)
    expect(ids).toHaveLength(1)

    await t1.store.clear()
    expect(await passkeyEnabled(t1.source)).toBe(false)
    expect(await passkeyCredentialIds(t1.source)).toEqual([])
    // Het gevolg dat de gebruiker moet kennen: een nieuw plan staat zonder passkey open.
    await t1.store.save('{"plan":"nieuw"}', { id: 'nieuw', name: 'g' })
    expect((await createKeyStore({ app: APP, indexedDB: d.factory }).get('dek'))?.mode).toBe('toestel')
    expect(await code(d.tab().store.list())).toBe('geen fout')

    // De wees-passkey wordt aan de browser gemeld (best effort).
    await forgetPasskeyCredentials(a.env, ids)
    expect(a.calls.signal).toBe(1)
  })

  it('zonder passkey: geen ids, en melden doet niets', async () => {
    const d = device()
    const a = fakeAuthenticator()
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    expect(await passkeyCredentialIds(t1.source)).toEqual([])
    await forgetPasskeyCredentials(a.env, [])
    await forgetPasskeyCredentials(null, ['abc'])
    expect(a.calls.signal).toBe(0)
  })

  it('een passkey in dek-nieuw (aanzetten onderbroken) telt ook, zonder dubbels', async () => {
    const d = device()
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    const rec = { id: 'dek-nieuw' as const, v: 1 as const, dekId: '00000000-0000-4000-8000-000000000009', mode: 'passkey' as const, createdAt: '2026-12-15T10:00:00.000Z', wrapped: new ArrayBuffer(40), credentialId: 'abc_-123', prfSalt: new ArrayBuffer(32), hkdfSalt: new ArrayBuffer(32) }
    await t1.source.keys.add(rec)
    expect(await passkeyCredentialIds(t1.source)).toEqual(['abc_-123'])
  })

  it('een signaal dat faalt, breekt het wissen niet', async () => {
    const a = fakeAuthenticator()
    const env = { ...a.env, signalUnknownCredential: () => Promise.reject(new DOMException('x', 'SecurityError')) }
    await expect(forgetPasskeyCredentials(env, ['abc'])).resolves.toBeUndefined()
  })
})

describe('test 11: onderbreking na elke stap van het aanzetten (§3.3)', () => {
  /** Na de onderbreking: een nieuwe start opent de records, met of zonder de passkey. */
  async function opensAfterRestart(d: ReturnType<typeof device>, env: ReturnType<typeof fakeAuthenticator>['env'], expected: string) {
    const t = d.tab()
    const first = await code(t.store.list())
    if (first === 'vergrendeld') await unlockWithPasskey({ source: t.source, env, app: APP, recordsDekId: await t.store.recordsDekId() })
    else expect(first).toBe('geen fout')
    expect((await t.store.open(planRef)).text).toBe(expected)
    return { t, locked: first === 'vergrendeld' }
  }

  it('na stap 2 (geregistreerd, niets bewaard): alles ongewijzigd, zonder passkey', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    await register(a.env)
    expect((await opensAfterRestart(d, a.env, PLAN)).locked).toBe(false)
  })

  it('na stap 4 (dek-nieuw bewaard, nog niet herversleuteld): zonder passkey, en een volgende poging ruimt het restant op', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    // De opslag "sterft" in stap 5, vóór de transactie.
    const dying = { ...t1.store, rekey: async () => { throw new Error('tabblad gesloten') }, recordsDekId: t1.store.recordsDekId }
    const keys = createKeyStore({ app: APP, indexedDB: d.factory })
    // Zonder opruimen (zoals een gesloten tabblad): delete doet niets.
    const noCleanup = createKeySource({ ...keys, get: keys.get, add: keys.add, promote: keys.promote, replaceDek: keys.replaceDek, delete: async () => {}, close: keys.close })
    noCleanup.setUnlocked(t1.source.current()!)
    await expect(enablePasskey({ source: noCleanup, store: dying, app: APP, registration: await register(a.env) })).rejects.toThrow()
    expect((await keys.get('dek-nieuw'))?.mode).toBe('passkey')

    const { t } = await opensAfterRestart(d, a.env, PLAN)
    // Een nieuwe poging ruimt het restant op en lukt.
    await enable(t, a.env)
    expect((await opensAfterRestart(d, a.env, PLAN)).locked).toBe(true)
  })

  it('stap 5 mislukt (drie conflicten): dek-nieuw weg, niets veranderd', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    const failing = { ...t1.store, rekey: async () => { throw new CryptoError('herversleutelen-mislukt') }, recordsDekId: t1.store.recordsDekId }
    expect(await code(enablePasskey({ source: t1.source, store: failing, app: APP, registration: await register(a.env) }))).toBe('herversleutelen-mislukt')
    expect(await createKeyStore({ app: APP, indexedDB: d.factory }).get('dek-nieuw')).toBeUndefined()
    expect((await opensAfterRestart(d, a.env, PLAN)).locked).toBe(false)
  })

  it('tussen stap 5 en 6 (herversleuteld, dek-nieuw nog niet gepromoveerd): de passkey opent, en stap 6 gebeurt alsnog', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: false })
    // Stap 6 faalt altijd (tabblad gesloten net na de transactie van stap 5).
    const t1 = d.tab((ks) => ({ ...ks, get: ks.get, add: async (r) => (r.id === 'dek-nieuw' && (await ks.get('dek-nieuw')) ? false : ks.add(r)), promote: async () => { throw new Error('tabblad gesloten') }, replaceDek: ks.replaceDek, delete: ks.delete, close: ks.close }))
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    await expect(enable(t1, a.env)).rejects.toThrow()
    const keys = createKeyStore({ app: APP, indexedDB: d.factory })
    expect((await keys.get('dek'))?.mode).toBe('toestel')
    expect((await keys.get('dek-nieuw'))?.dekId).toBe(await t1.raw.getMeta(DEK_ID_KEY))

    const { locked } = await opensAfterRestart(d, a.env, PLAN)
    expect(locked).toBe(true)
    // Stap 6 is nu gebeurd.
    expect((await keys.get('dek'))?.mode).toBe('passkey')
    expect(await keys.get('dek-nieuw')).toBeUndefined()
    expect((await opensAfterRestart(d, a.env, PLAN)).locked).toBe(true)
  })

  it('na stap 6: vergrendeld, de passkey opent', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    await enable(t1, a.env)
    expect((await opensAfterRestart(d, a.env, PLAN)).locked).toBe(true)
  })

  it('test 10: geen PRF bij het registreren: niets veranderd, laag 1 blijft', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfEnabled: false })
    const t1 = d.tab()
    await t1.store.save(PLAN, { id: 'plan', name: 'g' })
    const before = (await t1.raw.open(planRef)).text
    expect(await code(registerPasskey(a.env, 'x'))).toBe('prf-niet-beschikbaar')
    expect((await t1.raw.open(planRef)).text).toBe(before)
    expect(await passkeyEnabled(t1.source)).toBe(false)
    expect((await opensAfterRestart(d, a.env, PLAN)).locked).toBe(false)
  })
})

describe('recente documenten en de toestand vergrendeld (spec §3.5, B-30, startscherm #103)', () => {
  it('de recente lijst is leesbaar zonder ontgrendelde sleutel, en staat in een eigen database', async () => {
    const d = device()
    const a = fakeAuthenticator({ prfOnCreate: true })
    const t1 = d.tab()
    const docId = '4b7a0c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d'
    await t1.store.save(PLAN, { id: docId, name: 'g' })
    const recent = () => createRecentStore({ app: APP, mode: () => 'personal', indexedDB: d.factory, log: () => {} })
    const r1 = recent()
    await r1.add({ kind: 'indexeddb', key: docId })
    r1.close()
    await enable(t1, a.env)

    // Een nieuwe start: de records zijn vergrendeld...
    const t2 = d.tab()
    expect(await code(t2.store.list())).toBe('vergrendeld')
    // ...maar de launcher en het startscherm lezen de lijst zonder passkey of ontsleutelen.
    const calls = a.calls.get
    const r2 = recent()
    expect((await r2.list()).map((r) => r.key)).toEqual([docId])
    r2.close()
    expect(a.calls.get).toBe(calls)

    // Waarom een eigen database: de versleutelde store en de sleutelopslag kennen ze niet,
    // en "Opnieuw beginnen" op het ontgrendelscherm (records en sleutel wissen) raakt ze niet.
    const names = (await d.factory.databases()).map((x) => x.name)
    expect(names).toContain(RECENT_DATABASE)
    expect(names).not.toContain(`${RECENT_DATABASE}-sleutels`)
  })
})
