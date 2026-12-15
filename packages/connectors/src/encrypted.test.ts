import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CryptoError, createKeyStore, createKeySource, decryptRecord, generateDataKey, isEncryptedRecord, recordAadForDocument, toBase64, type DataKeySource } from '@binnenzak/core'
import { MARKER_TEXT, runConnectorContract, runLocalStoreContract } from './contract'
import { ENCRYPTED_FLAG, MAX_REENCRYPT_ATTEMPTS, UNENCRYPTED_REASON, createEncryptedStore } from './encrypted'
import { ConflictError, NotFoundError } from './errors'
import { createIndexedDbConnector, databaseName } from './indexeddb'
import { createMemoryConnector, type MemoryData } from './memory'

// Spec docs/specs/versleuteling.md §3.3, §3.5 en §8.1 punten 1, 5, 6, 7 en 8. Alleen fictieve gegevens.

const APP = 'gezinsplan'

/** Een "toestel": één nep-IndexedDB voor records en sleutels, met zoveel "tabbladen" als nodig. */
function device() {
  const factory = new IDBFactory()
  const opened: { close(): void }[] = []
  const raw = () => {
    const c = createIndexedDbConnector({ app: APP, indexedDB: factory })
    opened.push(c)
    return c
  }
  const tab = () => {
    const keys = createKeyStore({ app: APP, indexedDB: factory })
    opened.push(keys)
    return createEncryptedStore(raw(), { app: APP, keys: createKeySource(keys) })
  }
  return { factory, raw, tab, cleanup: () => opened.forEach((c) => c.close()) }
}

/** Alles wat er ruw in de database `binnenzak-<app>` staat, zonder wrapper of connector. */
async function rawDump(factory: IDBFactory): Promise<string> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = factory.open(databaseName(APP))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  const all = await Promise.all(['documents', 'backups', 'meta'].map((s) => new Promise<unknown[]>((resolve) => {
    const r = db.transaction(s).objectStore(s).getAll()
    r.onsuccess = () => resolve(r.result)
  })))
  db.close()
  return JSON.stringify(all)
}

/** Geen markeertekst, ook niet als base64 op elke uitlijning. */
function expectNoMarker(dump: string, marker: string) {
  expect(dump).not.toContain(marker)
  const bytes = new TextEncoder().encode(marker)
  for (let i = 0; i < 3; i++) {
    const b64 = toBase64(bytes.subarray(i)).replace(/=+$/, '').slice(2, -2)
    // Te korte stukjes komen toevallig in elke ciphertext voor; die zeggen niets.
    if (b64.length >= 8) expect(dump).not.toContain(b64)
  }
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p
  } catch (e) {
    return e
  }
  throw new Error('verwachtte een fout')
}
const codeOf = async (p: Promise<unknown>) => (await caught(p) as CryptoError).code

afterEach(() => vi.restoreAllMocks())

// Het volledige contract van #11 moet ook door de wrapper gelden: de app merkt geen verschil.
runConnectorContract('versleuteld (indexeddb)', () => {
  const d = device()
  return { connector: d.tab(), cleanup: d.cleanup }
}, { largeText: true, idOnCreate: true })

runLocalStoreContract('versleuteld (indexeddb)', () => {
  const d = device()
  return { store: d.tab(), second: d.tab, cleanup: d.cleanup }
})

runLocalStoreContract('versleuteld (memory)', () => {
  const data: MemoryData = { documents: new Map(), backups: [], meta: new Map() }
  const factory = new IDBFactory()
  const make = () => createEncryptedStore(createMemoryConnector({ data }), { app: APP, keys: createKeySource(createKeyStore({ app: APP, indexedDB: factory })) })
  return { store: make(), second: make }
})

describe('versleutelde opslag', () => {
  it('test 1 (acceptatiecriterium): geen markeertekst in de ruwe IndexedDB, ook niet in base64', async () => {
    const d = device()
    const store = d.tab()
    const doc = JSON.stringify({ naam: MARKER_TEXT, details: [`${MARKER_TEXT}-detail`], emoji: 'Zoë \u{1F600}' })
    const ref = await store.saveAtomic(doc, { id: 'plan', name: 'gezinsplan' }, { meta: { current: 'plan' }, backups: [{ text: `back-up ${MARKER_TEXT}`, reason: 'geen-json' }] })
    await store.save(doc, { ref, ifMatch: ref.etag })
    await store.commit({ backups: [{ text: `nog een ${MARKER_TEXT}`, reason: 'ongeldig' }] })
    const [b] = await store.listBackups()
    await store.moveToBackup((await store.list())[0], 'ongeldig', ['current'])
    const dump = await rawDump(d.factory)
    expectNoMarker(dump, MARKER_TEXT)
    expectNoMarker(dump, 'Zoë')
    // Wel terug te lezen via de wrapper.
    expect((await store.listBackups()).map((x) => x.text)).toEqual(expect.arrayContaining([doc, b.text]))
    // En elk ruw record heeft het recordformaat.
    const raw = d.raw()
    for (const x of await raw.listBackups()) expect(isEncryptedRecord(x.text)).toBe(true)
    d.cleanup()
  })

  it('test 2: een document onder een ander id zetten (AAD) maakt het onleesbaar, en het wordt niet gewist', async () => {
    const d = device()
    const store = d.tab()
    await store.save('{"a":1}', { id: 'a', name: 'g' })
    const raw = d.raw()
    const stolen = (await raw.open({ connector: 'indexeddb', id: 'a', name: 'g', etag: '' })).text
    await raw.save(stolen, { id: 'b', name: 'g' })
    expect(await codeOf(store.open({ connector: 'indexeddb', id: 'b', name: 'g', etag: '' }))).toBe('sleutel-kwijt')
    expect((await raw.open({ connector: 'indexeddb', id: 'b', name: 'g', etag: '' })).text).toBe(stolen)
    d.cleanup()
  })

  it('test 5: twee tabbladen die tegelijk voor het eerst starten, gebruiken dezelfde DEK', async () => {
    const d = device()
    const a = d.tab()
    const b = d.tab()
    const [ra] = await Promise.all([a.save('{"van":"a"}', { id: 'a', name: 'g' }), b.save('{"van":"b"}', { id: 'b', name: 'g' })])
    // Een derde tabblad (later gestart) opent allebei.
    const c = d.tab()
    expect((await c.open(ra)).text).toBe('{"van":"a"}')
    expect((await c.open({ ...ra, id: 'b' })).text).toBe('{"van":"b"}')
    d.cleanup()
  })

  it('test 6: een database van #11 wordt bij de eerste start volledig versleuteld, in één stap', async () => {
    const d = device()
    const old = d.raw()
    const plan = JSON.stringify({ naam: MARKER_TEXT })
    const ref = await old.saveAtomic(plan, { id: 'plan', name: 'gezinsplan' }, { meta: { current: 'plan', migratedFromLocalStorage: true }, backups: [{ text: `kapot ${MARKER_TEXT}`, reason: 'geen-json' }] })
    expect(await rawDump(d.factory)).toContain(MARKER_TEXT)

    const store = d.tab()
    expect(await store.getMeta('current')).toBe('plan')
    expect(await store.getMeta(ENCRYPTED_FLAG)).toBe(true)
    expectNoMarker(await rawDump(d.factory), MARKER_TEXT)
    const opened = await store.open(ref)
    expect(opened.text).toBe(plan)
    // De etag blijft: een tabblad met dit plan open krijgt geen onnodig conflict.
    expect(opened.ref.etag).toBe(ref.etag)
    expect((await store.listBackups()).map((b) => [b.text, b.reason])).toEqual([[`kapot ${MARKER_TEXT}`, 'geen-json']])
    d.cleanup()
  })

  it('test 6: een conflict tijdens de migratie verandert niets en wordt opnieuw geprobeerd', async () => {
    const d = device()
    const old = d.raw()
    await old.save('{"plan":1}', { id: 'plan', name: 'g' })
    const inner = d.raw()
    const real = inner.replaceTexts.bind(inner)
    let calls = 0
    inner.replaceTexts = async (input) => {
      calls++
      // Het eerste keer schrijft "een ander tabblad" net een nieuwe versie: de etag klopt niet meer.
      if (calls === 1) await old.save('{"plan":2}', { ref: (await old.list())[0], ifMatch: (await old.list())[0].etag })
      return real(input)
    }
    const store = createEncryptedStore(inner, { app: APP, keys: createKeySource(createKeyStore({ app: APP, indexedDB: d.factory })) })
    expect((await store.open({ connector: 'indexeddb', id: 'plan', name: 'g', etag: '' })).text).toBe('{"plan":2}')
    expect(calls).toBe(2)
    d.cleanup()
  })

  it('test 6: na drie conflicten herversleutelen-mislukt, en er is niets veranderd', async () => {
    const d = device()
    const old = d.raw()
    await old.save(`{"plan":"${MARKER_TEXT}"}`, { id: 'plan', name: 'g' })
    const inner = d.raw()
    let calls = 0
    inner.replaceTexts = async () => {
      calls++
      throw new ConflictError()
    }
    const store = createEncryptedStore(inner, { app: APP, keys: createKeySource(createKeyStore({ app: APP, indexedDB: d.factory })) })
    expect(await codeOf(store.list())).toBe('herversleutelen-mislukt')
    expect(calls).toBe(MAX_REENCRYPT_ATTEMPTS)
    expect(await old.getMeta(ENCRYPTED_FLAG)).toBeUndefined()
    expect((await old.open((await old.list())[0])).text).toBe(`{"plan":"${MARKER_TEXT}"}`)
    d.cleanup()
  })

  it('test 6: twee tabbladen die allebei migreren, migreren één keer', async () => {
    const d = device()
    await d.raw().save('{"plan":1}', { id: 'plan', name: 'g' })
    const a = d.tab()
    const b = d.tab()
    const [la, lb] = await Promise.all([a.list(), b.list()])
    expect(la).toHaveLength(1)
    expect(lb).toHaveLength(1)
    expect((await a.open(la[0])).text).toBe('{"plan":1}')
    expect((await b.open(lb[0])).text).toBe('{"plan":1}')
    d.cleanup()
  })

  it('test 7: een onversleuteld record na de vlag wordt een (versleutelde) back-up en verschijnt niet als plan', async () => {
    const d = device()
    const store = d.tab()
    await store.setMeta({ current: 'plan' })
    // Een oud tabblad (van vóór #12) schrijft nog onversleuteld.
    const ref = await d.raw().save(`{"oud":"${MARKER_TEXT}"}`, { id: 'plan', name: 'g' })
    const e = await caught(store.open(ref))
    expect(e).toBeInstanceOf(NotFoundError)
    expect(await store.list()).toEqual([])
    const backups = await store.listBackups()
    expect(backups.map((b) => [b.text, b.reason])).toEqual([[`{"oud":"${MARKER_TEXT}"}`, UNENCRYPTED_REASON]])
    expectNoMarker(await rawDump(d.factory), MARKER_TEXT)
    d.cleanup()
  })

  it('test 8: versleutelde records zonder sleutelrecord geven sleutel-kwijt, en er wordt niets gewist of overschreven', async () => {
    const d = device()
    const store = d.tab()
    const ref = await store.save('{"plan":1}', { id: 'plan', name: 'g' })
    const before = await rawDump(d.factory)
    // Deels gewiste browsergegevens: de sleuteldatabase is weg, de records niet.
    d.cleanup()
    await new Promise<void>((resolve) => {
      const r = d.factory.deleteDatabase('binnenzak-gezinsplan-sleutels')
      r.onsuccess = () => resolve()
    })
    const after = d.tab()
    expect(await codeOf(after.open(ref))).toBe('sleutel-kwijt')
    expect(await codeOf(after.save('{"nieuw":1}', { id: 'nieuw', name: 'g' }))).toBe('sleutel-kwijt')
    expect(await rawDump(d.factory)).toBe(before)
    // "Opnieuw beginnen": wissen kan zonder sleutel, daarna werkt de opslag met een nieuwe sleutel.
    await after.clear()
    await after.save('{"nieuw":1}', { id: 'nieuw', name: 'g' })
    expect((await after.list()).map((r) => r.id)).toEqual(['nieuw'])
    d.cleanup()
  })

  it('wissen verwijdert ook de sleutel: een restant van een record is daarna met niets meer te openen', async () => {
    const d = device()
    const store = d.tab()
    await store.save(`{"plan":"${MARKER_TEXT}"}`, { id: 'plan', name: 'g' })
    const keys = createKeyStore({ app: APP, indexedDB: d.factory })
    const old = await keys.get('dek')
    expect(old?.mode).toBe('toestel')
    // Een "restant": de ruwe ciphertext zoals die nog in niet-gecompacteerde bestanden kan staan.
    const stored = (await d.raw().open((await d.raw().list())[0])).text
    expect(isEncryptedRecord(stored)).toBe(true)
    await store.clear()
    expect(await keys.get('dek')).toBeUndefined()
    expect(await keys.get('dek-nieuw')).toBeUndefined()
    // Na het wissen: een nieuwe DEK, met een ander id, en het restant blijft onleesbaar.
    await store.save('{"nieuw":1}', { id: 'nieuw', name: 'g' })
    const fresh = await keys.get('dek')
    expect(fresh?.dekId).not.toBe(old?.dekId)
    const other = d.tab()
    expect((await other.list()).map((r) => r.id)).toEqual(['nieuw'])
    const freshKey = (fresh as { key: CryptoKey }).key
    await expect(decryptRecord(freshKey, stored, recordAadForDocument(APP, 'plan'))).rejects.toBeTruthy()
    keys.close()
    d.cleanup()
  })

  it('wissen met een ander tabblad open: dat tabblad kan niet meer schrijven met de oude sleutel', async () => {
    const d = device()
    const a = d.tab()
    const b = d.tab()
    await a.save('{"plan":1}', { id: 'plan', name: 'g' })
    expect((await b.list()).map((r) => r.id)).toEqual(['plan'])
    await a.clear()
    // B heeft de oude DEK nog in het geheugen; de controle op `dekId` (regel 5) houdt hem tegen.
    await expect(b.save('{"oud":1}', { id: 'oud', name: 'g' })).rejects.toBeInstanceOf(ConflictError)
    expect(await d.raw().list()).toEqual([])
    d.cleanup()
  })

  it('geen sleutelrecord, geen vlag, maar wel versleutelde records (meta kwijt): sleutel-kwijt', async () => {
    const d = device()
    const store = d.tab()
    await store.save('{"plan":1}', { id: 'plan', name: 'g' })
    d.cleanup()
    await new Promise<void>((resolve) => {
      const r = d.factory.deleteDatabase('binnenzak-gezinsplan-sleutels')
      r.onsuccess = () => resolve()
    })
    await d.raw().setMeta({ [ENCRYPTED_FLAG]: undefined })
    expect(await codeOf(d.tab().list())).toBe('sleutel-kwijt')
    d.cleanup()
  })

  it('geen-webcrypto: niets lezen of schrijven, ook niet onversleuteld', async () => {
    const d = device()
    const inner = d.raw()
    const store = createEncryptedStore(inner, { app: APP, keys: createKeySource(createKeyStore({ app: APP, indexedDB: d.factory })) })
    vi.spyOn(globalThis.crypto, 'subtle', 'get').mockReturnValue(undefined as unknown as SubtleCrypto)
    expect(await codeOf(store.save('{"a":1}', { id: 'a', name: 'g' }))).toBe('geen-webcrypto')
    vi.restoreAllMocks()
    expect(await inner.list()).toEqual([])
    d.cleanup()
  })

  it('een sleutelbron die vergrendeld is (passkey): niets lezen of schrijven', async () => {
    const d = device()
    const locked: DataKeySource = { load: async () => { throw new CryptoError('passkey-past-niet') } }
    const store = createEncryptedStore(d.raw(), { app: APP, keys: locked })
    expect(await codeOf(store.list())).toBe('passkey-past-niet')
    d.cleanup()
  })

  it('records van een andere sleutel worden nooit verwijderd bij moveToBackup of in listBackups', async () => {
    const d = device()
    const store = d.tab()
    await store.list()
    const other = createEncryptedStore(d.raw(), { app: APP, keys: { load: async () => ({ key: await generateDataKey(), dekId: (await store.recordsDekId())! }) } })
    // Een back-up met een vreemde sleutel (onmogelijk zonder fout, maar nooit stil laten verdwijnen).
    await other.commit({ backups: [{ text: 'vreemd', reason: 'r' }] })
    const list = await store.listBackups()
    expect(list).toHaveLength(1)
    expect(isEncryptedRecord(list[0].text)).toBe(true)
    d.cleanup()
  })
})
