import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { KeyStoreError, createKeySource, createKeyStore, isKeyRecord, keyDatabaseName, loadDeviceKey, type PasskeyKeyRecord } from './keystore'
import { decryptRecord, encryptRecord, generateDataKey } from './recordCrypto'

// Spec versleuteling.md §3.2, §3.3 en §8.1 punten 4 en 5.

const DEK_ID = '00000000-0000-4000-8000-000000000001'
const passkeyRecord = (id: 'dek' | 'dek-nieuw' = 'dek'): PasskeyKeyRecord => ({
  id,
  v: 1,
  dekId: DEK_ID,
  mode: 'passkey',
  createdAt: '2026-12-14T10:00:00.000Z',
  wrapped: new ArrayBuffer(40),
  credentialId: 'abc_-123',
  prfSalt: new ArrayBuffer(32),
  hkdfSalt: new ArrayBuffer(32),
})

describe('keystore', () => {
  it('een aparte database binnenzak-<app>-sleutels', async () => {
    const factory = new IDBFactory()
    const ks = createKeyStore({ app: 'gezinsplan', indexedDB: factory })
    await loadDeviceKey(ks, true)
    expect(keyDatabaseName('gezinsplan')).toBe('binnenzak-gezinsplan-sleutels')
    expect((await factory.databases()).map((d) => d.name)).toEqual(['binnenzak-gezinsplan-sleutels'])
    ks.close()
  })

  it('test 4: de bewaarde DEK is niet exporteerbaar, ook na opnieuw lezen', async () => {
    const factory = new IDBFactory()
    const ks = createKeyStore({ app: 'gezinsplan', indexedDB: factory })
    const first = await loadDeviceKey(ks, true)
    expect(first).toMatchObject({ kind: 'open', created: true })
    ks.close()
    const again = await loadDeviceKey(createKeyStore({ app: 'gezinsplan', indexedDB: factory }), false)
    expect(again.kind).toBe('open')
    const key = (again as { key: CryptoKey }).key
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
    // Dezelfde sleutel: wat de eerste versleutelde, opent de tweede.
    const rec = await encryptRecord((first as { key: CryptoKey }).key, 'tekst', 'aad')
    expect(await decryptRecord(key, rec, 'aad')).toBe('tekst')
  })

  it('test 5: twee gelijktijdige starts gebruiken dezelfde DEK (add + ConstraintError)', async () => {
    const factory = new IDBFactory()
    const a = createKeyStore({ app: 'gezinsplan', indexedDB: factory })
    const b = createKeyStore({ app: 'gezinsplan', indexedDB: factory })
    const [ra, rb] = await Promise.all([loadDeviceKey(a, true), loadDeviceKey(b, true)])
    expect(ra.kind).toBe('open')
    expect(rb.kind).toBe('open')
    // Precies één tabblad maakte de sleutel aan.
    expect([ra, rb].filter((r) => r.kind === 'open' && r.created)).toHaveLength(1)
    const ka = (ra as { key: CryptoKey }).key
    const kb = (rb as { key: CryptoKey }).key
    const rec = await encryptRecord(ka, 'van tabblad A', 'aad')
    expect(await decryptRecord(kb, rec, 'aad')).toBe('van tabblad A')
  })

  it('add van een bestaand id geeft false en overschrijft niets', async () => {
    const ks = createKeyStore({ app: 'g', indexedDB: new IDBFactory() })
    expect(await ks.add(passkeyRecord())).toBe(true)
    const key = await generateDataKey()
    expect(await ks.add({ id: 'dek', v: 1, dekId: DEK_ID, mode: 'toestel', key, createdAt: 'x' })).toBe(false)
    expect((await ks.get('dek'))?.mode).toBe('passkey')
  })

  it('zonder record en zonder aanmaken: none; een passkey-record: locked', async () => {
    const ks = createKeyStore({ app: 'g', indexedDB: new IDBFactory() })
    expect(await loadDeviceKey(ks, false)).toEqual({ kind: 'none' })
    await ks.add(passkeyRecord())
    expect((await loadDeviceKey(ks, true)).kind).toBe('locked')
  })

  it('promote: dek-nieuw wordt dek in één stap', async () => {
    const ks = createKeyStore({ app: 'g', indexedDB: new IDBFactory() })
    await loadDeviceKey(ks, true)
    await ks.add(passkeyRecord('dek-nieuw'))
    await ks.promote(DEK_ID)
    expect((await ks.get('dek'))?.mode).toBe('passkey')
    expect(await ks.get('dek-nieuw')).toBeUndefined()
    // Al gebeurd (een ander tabblad): geen fout.
    await ks.promote(DEK_ID)
    // Een ander dekId, zonder dek-nieuw: een fout, en dek blijft.
    await expect(ks.promote('00000000-0000-4000-8000-000000000002')).rejects.toBeInstanceOf(KeyStoreError)
    expect((await ks.get('dek'))?.mode).toBe('passkey')
  })

  it('forget (wissen): de DEK in het geheugen, dek en dek-nieuw zijn weg, ook in passkey-modus', async () => {
    const ks = createKeyStore({ app: 'g', indexedDB: new IDBFactory() })
    const source = createKeySource(ks)
    const first = await source.load(true)
    expect(first).not.toBeNull()
    await ks.add(passkeyRecord('dek-nieuw'))
    await source.forget()
    expect(source.current()).toBeNull()
    expect(await ks.get('dek')).toBeUndefined()
    expect(await ks.get('dek-nieuw')).toBeUndefined()
    // Zonder aanmaken is er niets meer; daarna een nieuwe DEK met een ander id.
    expect(await source.load(false)).toBeNull()
    expect((await source.load(true))?.dekId).not.toBe(first?.dekId)
    await ks.replaceDek(passkeyRecord('dek') as PasskeyKeyRecord & { id: 'dek' })
    await source.forget()
    expect(await ks.get('dek')).toBeUndefined()
    ks.close()
  })

  it('een onverwacht record wordt nooit als sleutel gebruikt', async () => {
    const factory = new IDBFactory()
    const ks = createKeyStore({ app: 'g', indexedDB: factory })
    await ks.add(passkeyRecord())
    await ks.replaceDek({ ...passkeyRecord(), wrapped: new ArrayBuffer(8) } as PasskeyKeyRecord & { id: 'dek' })
    await expect(ks.get('dek')).rejects.toMatchObject({ name: 'InvalidKeyRecord' })
    const exportable = await generateDataKey(true)
    expect(isKeyRecord({ id: 'dek', v: 1, dekId: DEK_ID, mode: 'toestel', key: exportable, createdAt: 'x' })).toBe(false)
    expect(isKeyRecord({ id: 'dek', v: 2, dekId: DEK_ID, mode: 'toestel', key: await generateDataKey(), createdAt: 'x' })).toBe(false)
    expect(isKeyRecord({ id: 'dek', v: 1, dekId: 'geen-uuid', mode: 'toestel', key: await generateDataKey(), createdAt: 'x' })).toBe(false)
    expect(isKeyRecord({ id: 'dek', v: 1, dekId: DEK_ID, mode: 'toestel', key: await generateDataKey(), createdAt: 'x' })).toBe(true)
  })

  it('zonder IndexedDB: KeyStoreError met alleen een naam', async () => {
    const ks = createKeyStore({ app: 'g', indexedDB: null })
    const e = await loadDeviceKey(ks, true).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(KeyStoreError)
    expect((e as Error).name).toBe('NotSupportedError')
  })
})
