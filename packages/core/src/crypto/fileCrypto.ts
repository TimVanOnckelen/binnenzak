/*
 * Laag 3: een `.binnenzak`-bestand versleutelen met een wachtwoordzin
 * (spec docs/specs/versleuteling.md §4 en §5, ADR-0004, ADR-0012, B-24, B-25, B-26).
 *
 * Geen eigen cryptografie: alleen WebCrypto (PBKDF2-HMAC-SHA256 en AES-GCM 256).
 *
 * Volgorde bij het lezen, en waarom:
 * 1. De envelop valideren (zoals readEnvelope). Een bestand is onbetrouwbare invoer.
 * 2. `alg` en `kdf` herkennen (`onbekende-versleuteling`), dan de vorm van iteraties, salt, IV en
 *    payload controleren (`ongeldige-versleuteling`). Pas daarna afleiden: een vervalst bestand
 *    met een miljard iteraties zou anders de tab laten vastlopen (§4.3, §7 punt 10).
 * 3. Afleiden en ontsleutelen, met de leesbare envelopvelden als AAD (§5.3).
 * 4. Het binnenste object is opnieuw onbetrouwbare invoer: het resultaat gaat door readEnvelope,
 *    en de app saniteert daarna zoals bij elk ander bestand.
 *
 * Privacy (ADR-0001): de zin en de afgeleide sleutel worden nooit bewaard en nooit gelogd. Fouten
 * zijn een CryptoError of FormatError met alleen een code.
 */
import {
  ENVELOPE_KEYS,
  FormatError,
  hasOwn,
  isObject,
  isValidEnvelope,
  orderKeys,
  readEncryptedEnvelope,
  readEnvelope,
  type Encryption,
  type Envelope,
} from '../envelope'
import { fromBase64, toBase64 } from './base64'
import { CryptoError, randomBytes, requireSubtle } from './errors'

export const FILE_ALG = 'AES-GCM-256'
export const FILE_KDF = 'PBKDF2-SHA256'
/** OWASP-aanbeveling voor PBKDF2-HMAC-SHA256 (spec §2). */
export const PBKDF2_ITERATIONS = 600_000
/**
 * Grenzen voor lezen en schrijven (§4.3). Lager: te zwak, waarschijnlijk niet van ons. Hoger:
 * een vervalst bestand kan de tab laten hangen, want PBKDF2 is niet te annuleren. B-36 legt de
 * bovengrens op 2.000.000: op een trager toestel hoogstens enkele seconden, dus geen
 * annuleerknop nodig, en nog ruim boven de 600.000 die we zelf schrijven.
 */
export const MIN_ITERATIONS = 100_000
export const MAX_ITERATIONS = 2_000_000
export const SALT_BYTES = 16
/**
 * Bovengrens voor de salt bij het lezen. Niet in de spec (die zegt "≥ 16 bytes"); een salt van
 * megabytes heeft geen nut en kost alleen geheugen. Te bevestigen bij de security-review.
 */
export const MAX_SALT_BYTES = 1024
export const IV_BYTES = 12
/** AES-GCM-tag van 128 bit: een kortere ciphertext kan nooit geldig zijn. */
const TAG_BYTES = 16
export const PASSPHRASE_MIN = 12
export const PASSPHRASE_MAX = 1024

/** Het voorvoegsel en de versie van de AAD (§5.3). Wijzigen breekt elk bestaand bestand. */
const AAD_TAG = 'binnenzak-envelop'
const AAD_VERSION = 1

const utf8 = (s: string) => new TextEncoder().encode(s)

/**
 * NFC: dezelfde zin geeft op macOS (vaak NFD bij invoer) en Windows dezelfde bytes. Geen trim:
 * een spatie kan bewust deel van de zin zijn (§2.1).
 */
export const normalizePassphrase = (zin: string): string => zin.normalize('NFC')

/** Lengte in tekens (codepunten), zoals een mens ze telt, na NFC. */
const passphraseLength = (zin: string) => Array.from(normalizePassphrase(zin)).length

/** Controleert een nieuwe zin bij het exporteren (§4.2). Gooit `zin-te-kort`, `zin-te-lang` of `zinnen-verschillen`. */
export function checkNewPassphrase(zin: string, herhaling: string): void {
  checkLength(zin)
  if (normalizePassphrase(zin) !== normalizePassphrase(herhaling)) throw new CryptoError('zinnen-verschillen')
}

function checkLength(zin: string) {
  const n = passphraseLength(zin)
  if (n < PASSPHRASE_MIN) throw new CryptoError('zin-te-kort')
  if (n > PASSPHRASE_MAX) throw new CryptoError('zin-te-lang')
}

/** De AAD van §5.3: een array van primitieven, dus de volgorde ligt vast. */
function fileAad(env: Envelope, enc: Encryption, iterations: number, salt: string): Uint8Array<ArrayBuffer> {
  return utf8(
    JSON.stringify([
      AAD_TAG, AAD_VERSION,
      env.formatVersion, env.app, env.schemaVersion, env.kind, env.id, env.createdAt, env.updatedAt,
      enc.alg, enc.kdf, iterations, salt,
    ]),
  )
}

/**
 * PBKDF2 → AES-GCM-sleutel. Niet-exporteerbaar en met één gebruik (§7 punten 2 en 3): zo kan
 * zelfs code die de sleutel in handen krijgt, ze niet naar buiten brengen.
 */
async function deriveFileKey(zin: string, salt: Uint8Array<ArrayBuffer>, iterations: number, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const subtle = requireSubtle()
  const base = await subtle.importKey('raw', utf8(normalizePassphrase(zin)), 'PBKDF2', false, ['deriveKey'])
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, [usage])
}

const validIterations = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= MIN_ITERATIONS && n <= MAX_ITERATIONS

export interface EncryptOptions {
  /** Alleen voor tests (sneller). Moet binnen de leesgrenzen liggen. */
  iterations?: number
}

/**
 * Versleutelt een geldige, onversleutelde envelop met een wachtwoordzin. Het resultaat schrijf
 * je met writeEnvelope. Volgens ADR-0012 gaan payload, history, comments en lock samen in de
 * ciphertext; leesbaar blijven alleen de velden van ADR-0012 punt 2. Onbekende velden gaan mee in de ciphertext.
 *
 * De oproeper controleert de herhaling van de zin vooraf met checkNewPassphrase.
 */
export async function encryptEnvelope(env: Envelope, zin: string, opts: EncryptOptions = {}): Promise<Envelope> {
  if (!isValidEnvelope(env) || env.encryption !== null) throw new FormatError('ongeldig')
  checkLength(zin)
  const iterations = opts.iterations ?? PBKDF2_ITERATIONS
  if (!validIterations(iterations)) throw new CryptoError('ongeldige-versleuteling')
  const subtle = requireSubtle()

  // Elke versleuteling een nieuwe salt en IV (§7 punt 4): nooit een IV hergebruiken.
  const saltBytes = randomBytes(SALT_BYTES)
  const iv = randomBytes(IV_BYTES)
  const salt = toBase64(saltBytes)
  const encryption: Encryption = { alg: FILE_ALG, kdf: FILE_KDF, params: { iterations, salt }, iv: toBase64(iv), keyRef: null }

  // Onbekende envelopvelden (van een ander of nieuwer hulpmiddel) kunnen persoonsgegevens bevatten:
  // ze gaan mee in de ciphertext, nooit leesbaar ernaast (ADR-0001; afwijking van ADR-0012 punt 3,
  // voorgesteld in ADR-0016).
  const known = new Set<string>(ENVELOPE_KEYS)
  const extra: Record<string, unknown> = {}
  const outer: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(env)) {
    if (known.has(k)) outer[k] = v
    else if (k !== '__proto__') extra[k] = v
  }
  const inner = {
    payload: env.payload, history: env.history ?? [], comments: env.comments ?? [], lock: env.lock ?? null,
    ...(Object.keys(extra).length ? { extra } : {}),
  }
  const key = await deriveFileKey(zin, saltBytes, iterations, 'encrypt')
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: fileAad(env, encryption, iterations, salt), tagLength: 128 },
    key,
    utf8(JSON.stringify(inner)),
  )
  return orderKeys(
    { ...outer, lock: null, history: [], comments: [], encryption, payload: toBase64(new Uint8Array(ct)) },
    ENVELOPE_KEYS,
  ) as Envelope
}

interface CheckedEncryption {
  enc: Encryption
  iterations: number
  saltText: string
  salt: Uint8Array<ArrayBuffer>
  iv: Uint8Array<ArrayBuffer>
  ct: Uint8Array<ArrayBuffer>
}

/** Stap 2: herkennen en de vorm controleren, zonder iets af te leiden of te ontsleutelen. */
function checkEncryption(env: Envelope): CheckedEncryption {
  const enc = env.encryption
  if (!enc) throw new FormatError('ongeldig')
  // Onbekend eerst: een nieuwere versie kan andere parameters hebben, dat is geen beschadiging.
  if (enc.alg !== FILE_ALG || enc.kdf !== FILE_KDF || enc.keyRef !== null) throw new CryptoError('onbekende-versleuteling')
  const params = enc.params
  const iterations = hasOwn(params, 'iterations') ? params.iterations : undefined
  if (!validIterations(iterations)) throw new CryptoError('ongeldige-versleuteling')
  const saltText = hasOwn(params, 'salt') ? params.salt : undefined
  const salt = fromBase64(saltText)
  if (!salt || salt.length < SALT_BYTES || salt.length > MAX_SALT_BYTES) throw new CryptoError('ongeldige-versleuteling')
  const iv = fromBase64(enc.iv)
  if (!iv || iv.length !== IV_BYTES) throw new CryptoError('ongeldige-versleuteling')
  const ct = fromBase64(env.payload)
  if (!ct || ct.length < TAG_BYTES) throw new CryptoError('ongeldige-versleuteling')
  return { enc, iterations, saltText: saltText as string, salt, iv, ct }
}

/**
 * Ontsleutelt een versleuteld bestand (de JSON-waarde, onbetrouwbaar). Geeft een gevalideerde
 * envelop met `encryption: null` terug, klaar voor het gewone leespad (migrate, normaliseren,
 * saniteren).
 *
 * Fouten: FormatError (geen envelop, andere app, ongeldig volgens het schema) of CryptoError
 * (`onbekende-versleuteling`, `ongeldige-versleuteling`, `verkeerde-zin`).
 */
export async function decryptEnvelope(value: unknown, zin: string, app: string): Promise<Envelope> {
  const env = readEncryptedEnvelope(value, app)
  const c = checkEncryption(env)
  // Een zin die we nooit zouden aanvaarden bij het schrijven, kan dit bestand niet openen. Niet
  // afleiden: dat zou alleen werk kosten.
  const n = passphraseLength(zin)
  if (n === 0 || n > PASSPHRASE_MAX) throw new CryptoError('verkeerde-zin')

  const subtle = requireSubtle()
  const key = await deriveFileKey(zin, c.salt, c.iterations, 'decrypt')
  let plain: ArrayBuffer
  try {
    plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: c.iv, additionalData: fileAad(env, c.enc, c.iterations, c.saltText), tagLength: 128 },
      key,
      c.ct,
    )
  } catch {
    // AES-GCM zegt niet waarom: een verkeerde zin of een gewijzigd bestand is niet te
    // onderscheiden. Daarom één code en één melding voor beide (§6).
    throw new CryptoError('verkeerde-zin')
  }

  // Geauthenticeerd, maar nog steeds onbetrouwbaar: wie de zin kent, kan alles versleutelen.
  let inner: unknown
  try {
    inner = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain))
  } catch {
    throw new CryptoError('ongeldige-versleuteling')
  }
  if (!isObject(inner) || !hasOwn(inner, 'payload')) throw new CryptoError('ongeldige-versleuteling')
  // Onbekende velden die bij het versleutelen mee in de ciphertext gingen, terugzetten. Nooit
  // bekende velden overschrijven, en nooit __proto__ (prototype-vervuiling).
  const extra: Record<string, unknown> = {}
  if (hasOwn(inner, 'extra') && isObject(inner.extra)) {
    const known = new Set<string>(ENVELOPE_KEYS)
    for (const [k, v] of Object.entries(inner.extra)) if (!known.has(k) && k !== '__proto__') extra[k] = v
  }
  // Van de buitenste envelop alleen de bekende velden. Waarom: een onbekend veld naast de
  // ciphertext valt niet onder de AAD, dus wie het bestand in handen heeft, kan er ongemerkt iets
  // bijzetten. Na het ontsleutelen zou dat er even betrouwbaar uitzien als de rest, en bij het
  // volgende versleutelen zelfs mee in de ciphertext gaan. Onze schrijver zet onbekende velden
  // altijd in de ciphertext (encryptEnvelope), dus van ons valt er niets weg. Afwijking van
  // ADR-0012 punt 3 en ADR-0003 punt 5: voorgesteld in ADR-0016, spec §11 punt 20.
  const outer: Record<string, unknown> = {}
  for (const k of ENVELOPE_KEYS) if (hasOwn(env, k)) outer[k] = env[k]
  const opened = {
    ...outer,
    ...extra,
    lock: hasOwn(inner, 'lock') ? inner.lock : null,
    history: hasOwn(inner, 'history') ? inner.history : [],
    comments: hasOwn(inner, 'comments') ? inner.comments : [],
    encryption: null,
    payload: inner.payload,
  }
  // Dezelfde validatie als een onversleuteld bestand (FormatError 'ongeldig' bij een fout).
  return readEnvelope(orderKeys(opened, ENVELOPE_KEYS), app)
}
