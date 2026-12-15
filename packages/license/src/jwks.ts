/*
 * De vertrouwde publieke sleutels (#19, spec licentietoken §4).
 *
 * Waarom meegebouwd en niet opgehaald (§4.2): een opgehaalde JWKS moet offline ook werken, dus
 * gecachet worden. Een gecachete JWKS kan iemand in localStorage vervangen door een eigen sleutel,
 * en dan elke token vervalsen. Met een meegebouwde JWKS moet hij de bundle zelf aanpassen, en dat
 * aanvaardt ADR-0005 als grens. De prijs: een nieuwe sleutel werkt pas na een app-update, daarom
 * staat er altijd een reservesleutel in (rotatieprocedure in de README).
 */
import jwksJson from '../jwks.json'
import { LicenseError } from './types'
import { KID_PATTERN, base64urlDecode } from './encoding'

export interface PublicJwk {
  readonly kty: 'EC'
  readonly crv: 'P-256'
  readonly x: string
  readonly y: string
  readonly kid: string
  readonly use: 'sig'
  readonly alg: 'ES256'
}

declare const trusted: unique symbol
/** Een JWKS die door `parseJwks` gecontroleerd is. Alleen zo'n JWKS aanvaardt de verificatie. */
export interface TrustedJwks {
  readonly keys: readonly PublicJwk[]
  readonly [trusted]: true
}

export type JwksErrorCode = 'geen-object' | 'ongeldige-sleutel' | 'privesleutel' | 'dubbele-kid'

// Vaste boodschappen: een JWKS-fout komt in een build- of testlog, en mag nooit een privédeel
// (`d`) citeren dat er per vergissing in stond.
const MESSAGES: Record<JwksErrorCode, string> = {
  'geen-object': 'jwks.json moet een object zijn met alleen een lijst "keys".',
  'ongeldige-sleutel': 'jwks.json bevat een sleutel die geen publieke EC P-256-sleutel voor ES256 is.',
  privesleutel: 'jwks.json bevat een privésleutel. Verwijder die meteen en vervang de sleutel (noodrotatie).',
  'dubbele-kid': 'jwks.json bevat twee sleutels met dezelfde kid.',
}

export class JwksError extends Error {
  readonly code: JwksErrorCode
  constructor(code: JwksErrorCode) {
    super(MESSAGES[code])
    this.name = 'JwksError'
    this.code = code
  }
}

const KEY_FIELDS = new Set(['kty', 'crv', 'x', 'y', 'kid', 'use', 'alg'])
// Velden die op een privésleutel wijzen (EC en RSA). Apart gemeld, omdat dit een incident is.
const PRIVATE_FIELDS = new Set(['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'])

/** Alleen resultaten van parseJwks; zo kan de verificatie geen ongecontroleerde JWKS krijgen. */
const checked = new WeakSet<object>()

const isCoordinate = (v: unknown): v is string => {
  if (typeof v !== 'string') return false
  try {
    return base64urlDecode(v).length === 32
  } catch {
    return false
  }
}

/**
 * Controleert een JWKS strikt (spec §4.1). Gooit `JwksError`. Een allowlist van velden: alles
 * wat niet exact een publieke P-256-sleutel voor ES256 is, is een fout.
 */
export function parseJwks(json: unknown): TrustedJwks {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new JwksError('geen-object')
  const top = Object.keys(json)
  if (top.length !== 1 || top[0] !== 'keys') throw new JwksError('geen-object')
  const list = (json as { keys: unknown }).keys
  if (!Array.isArray(list)) throw new JwksError('geen-object')
  const kids = new Set<string>()
  const keys = list.map((raw: unknown): PublicJwk => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new JwksError('ongeldige-sleutel')
    const fields = Object.keys(raw)
    if (fields.some((f) => PRIVATE_FIELDS.has(f))) throw new JwksError('privesleutel')
    if (fields.length !== KEY_FIELDS.size || fields.some((f) => !KEY_FIELDS.has(f))) throw new JwksError('ongeldige-sleutel')
    const k = raw as Record<string, unknown>
    if (k.kty !== 'EC' || k.crv !== 'P-256' || k.use !== 'sig' || k.alg !== 'ES256') throw new JwksError('ongeldige-sleutel')
    if (typeof k.kid !== 'string' || !KID_PATTERN.test(k.kid)) throw new JwksError('ongeldige-sleutel')
    if (!isCoordinate(k.x) || !isCoordinate(k.y)) throw new JwksError('ongeldige-sleutel')
    if (kids.has(k.kid)) throw new JwksError('dubbele-kid')
    kids.add(k.kid)
    return Object.freeze({ kty: 'EC', crv: 'P-256', x: k.x, y: k.y, kid: k.kid, use: 'sig', alg: 'ES256' })
  })
  const result = Object.freeze({ keys: Object.freeze(keys) }) as unknown as TrustedJwks
  checked.add(result)
  return result
}

/**
 * De meegebouwde JWKS. Een ongeldig jwks.json gooit al bij het laden van de module; de test R4
 * op het echte bestand houdt dat uit `main`.
 */
export const TRUSTED_JWKS: TrustedJwks = parseJwks(jwksJson)

const imported = new WeakMap<PublicJwk, Promise<CryptoKey>>()

/**
 * De CryptoKey voor `kid`, alleen uit een gecontroleerde JWKS. Gooit `onbekende-sleutel`.
 * Opzoeken in de lijst (niet als eigenschap van een object), zodat een kid als `constructor` of
 * `__proto__` nooit iets van Object.prototype oplevert.
 */
export async function importTrustedKey(jwks: TrustedJwks, kid: string): Promise<CryptoKey> {
  if (!checked.has(jwks)) throw new LicenseError('onbekende-sleutel')
  const jwk = jwks.keys.find((k) => k.kid === kid)
  if (!jwk) throw new LicenseError('onbekende-sleutel')
  let key = imported.get(jwk)
  if (!key) {
    // Alleen de publieke velden, niet extraheerbaar, alleen om te verifiëren.
    key = crypto.subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: false },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    )
    imported.set(jwk, key)
  }
  try {
    return await key
  } catch {
    // Een punt dat niet op de curve ligt, of geen WebCrypto: deze sleutel is onbruikbaar.
    imported.delete(jwk)
    throw new LicenseError('onbekende-sleutel')
  }
}
