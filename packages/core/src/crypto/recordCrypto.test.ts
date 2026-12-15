import { describe, expect, it } from 'vitest'
import {
  RecordDecryptError,
  decryptRecord,
  encryptRecord,
  generateDataKey,
  isEncryptedRecord,
  recordAadForBackup,
  recordAadForDocument,
} from './recordCrypto'

// Spec versleuteling.md §3.5 en §8.1 punten 2, 3 en 4. Alleen fictieve gegevens.

const MARK = 'MARKER-Geheime-Voornaam'
const TEXT = JSON.stringify({ formatVersion: 1, payload: { name: MARK, emoji: 'Zoë \u{1F600}' } })
const aad = recordAadForDocument('gezinsplan', 'plan-1')

const reason = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return e instanceof RecordDecryptError ? e.reason : `andere fout: ${String(e)}`
  }
  return 'geen fout'
}

describe('recordCrypto', () => {
  it('heen en terug, UTF-8 byte-gelijk, en het record bevat geen klare tekst', async () => {
    const key = await generateDataKey()
    const rec = await encryptRecord(key, TEXT, aad)
    expect(rec).not.toContain(MARK)
    expect(isEncryptedRecord(rec)).toBe(true)
    expect(JSON.parse(rec)).toEqual({ bz: 'rec', v: 1, alg: 'A256GCM', iv: expect.any(String), ct: expect.any(String) })
    expect(await decryptRecord(key, rec, aad)).toBe(TEXT)
  })

  it('test 3: twee keer dezelfde tekst geeft een andere iv en ct', async () => {
    const key = await generateDataKey()
    const a = JSON.parse(await encryptRecord(key, TEXT, aad))
    const b = JSON.parse(await encryptRecord(key, TEXT, aad))
    expect(a.iv).not.toBe(b.iv)
    expect(a.ct).not.toBe(b.ct)
  })

  it('test 2: een andere DEK of een ander id (AAD) faalt', async () => {
    const key = await generateDataKey()
    const rec = await encryptRecord(key, TEXT, aad)
    expect(await reason(decryptRecord(await generateDataKey(), rec, aad))).toBe('ontsleutelen-mislukt')
    expect(await reason(decryptRecord(key, rec, recordAadForDocument('gezinsplan', 'plan-2')))).toBe('ontsleutelen-mislukt')
    expect(await reason(decryptRecord(key, rec, recordAadForDocument('andere-app', 'plan-1')))).toBe('ontsleutelen-mislukt')
    expect(await reason(decryptRecord(key, rec, recordAadForBackup('gezinsplan')))).toBe('ontsleutelen-mislukt')
  })

  it('test 4: de DEK is niet exporteerbaar', async () => {
    const key = await generateDataKey()
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
  })

  it('een onversleuteld record of een kapot record is geen record', async () => {
    const key = await generateDataKey()
    const rec = JSON.parse(await encryptRecord(key, TEXT, aad))
    for (const text of [
      TEXT,
      '',
      'geen json',
      JSON.stringify({ ...rec, extra: 1 }),
      JSON.stringify({ ...rec, v: 2 }),
      JSON.stringify({ ...rec, iv: 'AAAA' }),
      JSON.stringify({ ...rec, ct: 'AAAA' }),
      JSON.stringify({ formatVersion: 1, bz: 'rec', v: 1, alg: 'A256GCM', iv: rec.iv, ct: rec.ct }),
    ]) {
      expect(isEncryptedRecord(text), text.slice(0, 40)).toBe(false)
      expect(await reason(decryptRecord(key, text, aad))).toBe('geen-record')
    }
  })

  it('een gewijzigd record faalt', async () => {
    const key = await generateDataKey()
    const rec = JSON.parse(await encryptRecord(key, TEXT, aad))
    const ct = rec.ct as string
    const flipped = (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1)
    expect(await reason(decryptRecord(key, JSON.stringify({ ...rec, ct: flipped }), aad))).toBe('ontsleutelen-mislukt')
  })

  it('fouten bevatten geen inhoud', async () => {
    const key = await generateDataKey()
    const rec = await encryptRecord(key, TEXT, aad)
    try {
      await decryptRecord(await generateDataKey(), rec, aad)
    } catch (e) {
      const err = e as Error
      for (const s of [String(err), err.stack ?? '', JSON.stringify(err)]) {
        expect(s).not.toContain(MARK)
        expect(s).not.toContain(JSON.parse(rec).iv)
      }
    }
  })
})
