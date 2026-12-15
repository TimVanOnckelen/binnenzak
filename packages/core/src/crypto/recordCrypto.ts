/*
 * Laag 1 en 2: één record in IndexedDB versleutelen met de data-sleutel (DEK)
 * (spec docs/specs/versleuteling.md §3.5).
 *
 * Recordformaat, in plaats van de klare tekst:
 *   {"bz":"rec","v":1,"alg":"A256GCM","iv":"<base64, 12 bytes>","ct":"<base64, ciphertext+tag>"}
 *
 * AAD per soort record:
 * - document: `binnenzak/v1/record/<app>/doc/<id>`. Zo kan niemand een document onder een
 *   ander id zetten (of twee documenten verwisselen) zonder dat het ontsleutelen faalt.
 * - back-up: `binnenzak/v1/record/<app>/backup`. Een back-up krijgt zijn id pas bij het
 *   toevoegen (autoIncrement), dus zonder id.
 *
 * Geen eigen cryptografie: AES-GCM 256 van WebCrypto met een nieuwe willekeurige IV per
 * versleuteling (§2: met 96 bit en minder dan 2^32 versleutelingen per sleutel verwaarloosbaar).
 */
import { fromBase64, toBase64 } from './base64'
import { randomBytes, requireSubtle } from './errors'

const IV_BYTES = 12
const TAG_BYTES = 16
const RECORD_KEYS = ['bz', 'v', 'alg', 'iv', 'ct']

export const recordAadForDocument = (app: string, id: string): string => `binnenzak/v1/record/${app}/doc/${id}`
export const recordAadForBackup = (app: string): string => `binnenzak/v1/record/${app}/backup`

interface ParsedRecord {
  iv: Uint8Array<ArrayBuffer>
  ct: Uint8Array<ArrayBuffer>
}

/**
 * Leest het recordformaat, of `null` als de tekst geen versleuteld record is (bv. een
 * onversleuteld record van #11). Streng: precies deze vijf velden. Een klare envelop heeft altijd
 * `formatVersion` en wordt dus nooit voor een record aangezien.
 */
function parseRecord(text: string): ParsedRecord | null {
  if (!text.startsWith('{"bz":"rec"')) return null
  let o: unknown
  try {
    o = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null
  const r = o as Record<string, unknown>
  const keys = Object.keys(r)
  if (keys.length !== RECORD_KEYS.length || !RECORD_KEYS.every((k) => keys.includes(k))) return null
  if (r.bz !== 'rec' || r.v !== 1 || r.alg !== 'A256GCM') return null
  const iv = fromBase64(r.iv)
  const ct = fromBase64(r.ct)
  if (!iv || iv.length !== IV_BYTES || !ct || ct.length < TAG_BYTES) return null
  return { iv, ct }
}

/** true als de tekst het versleutelde recordformaat heeft. */
export const isEncryptedRecord = (text: string): boolean => parseRecord(text) !== null

/** Klare tekst naar een versleuteld record. */
export async function encryptRecord(key: CryptoKey, text: string, aad: string): Promise<string> {
  const subtle = requireSubtle()
  const iv = randomBytes(IV_BYTES)
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad), tagLength: 128 },
    key,
    new TextEncoder().encode(text),
  )
  return JSON.stringify({ bz: 'rec', v: 1, alg: 'A256GCM', iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) })
}

/** Waarom ontsleutelen faalde. Bewust zonder details: alleen een vaste reden (ADR-0001). */
export type RecordFailure = 'geen-record' | 'ontsleutelen-mislukt'

export class RecordDecryptError extends Error {
  readonly reason: RecordFailure
  constructor(reason: RecordFailure) {
    super(`binnenzak-record: ${reason}`)
    this.name = 'RecordDecryptError'
    this.reason = reason
  }
}

/**
 * Een versleuteld record naar klare tekst. Gooit RecordDecryptError:
 * - `geen-record`: de tekst heeft het recordformaat niet (onversleuteld of kapot);
 * - `ontsleutelen-mislukt`: een andere sleutel, een ander id (AAD) of een gewijzigd record.
 */
export async function decryptRecord(key: CryptoKey, stored: string, aad: string): Promise<string> {
  const r = parseRecord(stored)
  if (!r) throw new RecordDecryptError('geen-record')
  const subtle = requireSubtle()
  let plain: ArrayBuffer
  try {
    plain = await subtle.decrypt({ name: 'AES-GCM', iv: r.iv, additionalData: new TextEncoder().encode(aad), tagLength: 128 }, key, r.ct)
  } catch {
    throw new RecordDecryptError('ontsleutelen-mislukt')
  }
  try {
    // ignoreBOM: een BOM vooraan hoort bij de tekst en moet byte-gelijk terugkomen (de
    // contractsuite van #11 bewaart een kapot record met BOM als back-up). Standaard slikt
    // TextDecoder die stil in.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plain)
  } catch {
    throw new RecordDecryptError('ontsleutelen-mislukt')
  }
}

/** Een nieuwe DEK voor records. `extractable` alleen true tijdens het omhullen (§3.1). */
export const generateDataKey = (extractable = false): Promise<CryptoKey> =>
  requireSubtle().generateKey({ name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']) as Promise<CryptoKey>
