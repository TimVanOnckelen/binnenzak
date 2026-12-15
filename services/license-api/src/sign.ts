/*
 * Licentietokens tekenen (#18, spec licentie-API §4.1 stap 6 en §7.3, spec licentietoken §2).
 *
 * Geen eigen cryptografie: ECDSA P-256 met SHA-256 via WebCrypto, dat de handtekening in het
 * P1363-formaat (r||s, 64 bytes) teruggeeft, precies wat JWS ES256 vraagt. Zelfgeschreven is
 * alleen de JWS-opbouw (base64url, uit @binnenzak/license).
 *
 * Waarom de controle tegen de meegebouwde JWKS bij het laden (spec §4.2, L9): een app vertrouwt
 * alleen sleutels uit packages/license/jwks.json. Tekent de API met een andere sleutel (een
 * vergeten rotatie, een tikfout in het secret), dan zou elke gebruiker een token krijgen die zijn
 * app weigert. Liever meteen 503 en een rode smoketest dan een stille storing bij alle klanten.
 */
import { KID_PATTERN, base64urlEncode, parseJwks, type LicenseClaims, type TrustedJwks } from '@binnenzak/license'

export interface Signer {
  kid: string
  sign(claims: LicenseClaims & { iss: string }): Promise<string>
}

export class SignerUnavailable extends Error {
  constructor() {
    super('tekensleutel-onbruikbaar')
    this.name = 'SignerUnavailable'
  }
}

const PRIVATE_FIELDS = new Set(['kty', 'crv', 'x', 'y', 'd', 'kid', 'alg', 'use', 'key_ops', 'ext'])

const own = (obj: Record<string, unknown>, key: string): unknown =>
  Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined

const enc = (value: unknown) => base64urlEncode(new TextEncoder().encode(JSON.stringify(value)))

/**
 * Maakt een signer uit de privé-JWK (secret LICENSE_SIGNING_JWK) en de meegebouwde JWKS.
 * Gooit SignerUnavailable als de sleutel ongeldig is of niet in de JWKS staat. Gooit nooit een
 * fout met (een deel van) de sleutel erin.
 */
export async function createSigner(privateJwkText: string, jwksText: string): Promise<Signer> {
  let jwks: TrustedJwks
  let jwk: Record<string, unknown>
  try {
    jwks = parseJwks(JSON.parse(jwksText))
    const parsed: unknown = JSON.parse(privateJwkText)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error()
    jwk = parsed as Record<string, unknown>
  } catch {
    throw new SignerUnavailable()
  }
  if (Object.keys(jwk).some((k) => !PRIVATE_FIELDS.has(k))) throw new SignerUnavailable()
  const kid = own(jwk, 'kid')
  const x = own(jwk, 'x')
  const y = own(jwk, 'y')
  const d = own(jwk, 'd')
  if (own(jwk, 'kty') !== 'EC' || own(jwk, 'crv') !== 'P-256') throw new SignerUnavailable()
  if (typeof kid !== 'string' || !KID_PATTERN.test(kid) || typeof x !== 'string' || typeof y !== 'string' || typeof d !== 'string') {
    throw new SignerUnavailable()
  }
  const pub = jwks.keys.find((k) => k.kid === kid)
  if (!pub || pub.x !== x || pub.y !== y) throw new SignerUnavailable()

  let privateKey: CryptoKey
  let publicKey: CryptoKey
  try {
    // Niet exporteerbaar (spec §7.3): de privésleutel kan na het laden niet meer uit het
    // geheugen als JWK gehaald worden, ook niet door een fout in onze eigen code.
    privateKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d, ext: false }, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'sign',
    ])
    publicKey = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, ext: false }, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'verify',
    ])
    // Waarom een proefhandtekening: WebCrypto controleert niet altijd dat `d` bij `x`/`y` hoort.
    // Zo weten we zeker dat de app een token van deze sleutel aanvaardt.
    const probe = new TextEncoder().encode('binnenzak-sleutelcontrole')
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, probe)
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, sig, probe))) throw new Error()
  } catch {
    throw new SignerUnavailable()
  }

  return {
    kid,
    async sign(claims) {
      // Exact deze header en exact deze claims, in deze volgorde (spec licentietoken §2.2 en §2.3).
      const header = { alg: 'ES256', typ: 'JWT', kid }
      const payload = {
        iss: claims.iss,
        sub: claims.sub,
        tid: claims.tid,
        apps: claims.apps,
        tier: claims.tier,
        deviceMode: claims.deviceMode,
        features: claims.features,
        iat: claims.iat,
        exp: claims.exp,
        graceUntil: claims.graceUntil,
      }
      const input = `${enc(header)}.${enc(payload)}`
      const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(input))
      return `${input}.${base64urlEncode(new Uint8Array(sig))}`
    },
  }
}
