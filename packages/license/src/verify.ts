/*
 * Lokale verificatie van de licentietoken (#19, spec licentietoken §2, ADR-0005).
 *
 * Geen eigen cryptografie: de handtekening controleert WebCrypto (ECDSA P-256 met SHA-256).
 * Zelfgeschreven is alleen formaatcode: base64url, de strikte header en de claimcontrole.
 * Waarom geen JWT-bibliotheek (bv. `jose`): we hebben precies één algoritme en een vaste header
 * nodig, en elke extra dependency is extra code in de bundle die ook gereviewd moet worden.
 * Deze afweging vraagt een menselijke security-review (tier kritiek).
 */
import { LicenseError, type LicenseClaims } from './types'
import { importTrustedKey, type TrustedJwks } from './jwks'
import { KID_PATTERN, base64urlDecode } from './encoding'

export { base64urlDecode, base64urlEncode } from './encoding'

/** De enige uitgever die de client vertrouwt (spec §2.3). */
export const LICENSE_ISSUER = 'https://api.binnenzak.be'

const DAY = 24 * 60 * 60
/** Langer: weigeren zonder te decoderen (spec §2.1). Begrenst het werk voor kapotte of kwaadaardige invoer. */
export const MAX_TOKEN_LENGTH = 4096
/** Toegelaten klokverschil tussen server en toestel, in seconden (spec §2.3). */
const CLOCK_SKEW = 300
/** `exp` hoogstens 7 dagen na `iat` (ADR-0005). */
const MAX_VALIDITY = 7 * DAY
/** `graceUntil` hoogstens 14 dagen na `exp` (B-15). */
const MAX_GRACE = 14 * DAY

const TOKEN_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const NAME = /^[a-z0-9-]{1,32}$/

// ---------------------------------------------------------------------------------------------
// JSON

const utf8 = new TextDecoder('utf-8', { fatal: true })

/**
 * Een segment als gewoon JSON-object. Geen array, geen `null`, geen getal. Ongeldige UTF-8 of
 * ongeldige JSON is een formaatfout. Het resultaat wordt alleen gelezen via `own`, nooit
 * gekopieerd, zodat `__proto__` en vergelijkbare sleutels niets vervuilen.
 */
function decodeJsonObject(segment: string): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(utf8.decode(base64urlDecode(segment)))
  } catch {
    throw new LicenseError('ongeldig-formaat')
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new LicenseError('ongeldig-formaat')
  return value as Record<string, unknown>
}

const own = (obj: Record<string, unknown>, key: string): unknown =>
  Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined

// ---------------------------------------------------------------------------------------------
// Header (spec §2.2)

const HEADER_FIELDS = new Set(['alg', 'typ', 'kid'])

/**
 * Strikte header: precies `alg`, `typ` en `kid`, met vaste waarden voor `alg` en `typ`.
 * Waarom een allowlist en geen lijst van verboden velden: `jwk`, `jku`, `x5u`, `x5c` en `crit`
 * zijn de bekende manieren om een verifier een eigen sleutel of andere regels op te dringen. Een
 * allowlist houdt ook toekomstige varianten tegen en is eenvoudiger te reviewen.
 * Waarom `alg` controleren maar nooit gebruiken: het algoritme kiest de client zelf (ES256). Zo
 * zijn `none` en HMAC met de publieke sleutel als geheim (de klassieke JWT-aanvallen) uitgesloten.
 */
function readHeader(segment: string): { kid: string } {
  const header = decodeJsonObject(segment)
  const keys = Object.keys(header)
  if (keys.length !== HEADER_FIELDS.size || keys.some((k) => !HEADER_FIELDS.has(k))) throw new LicenseError('ongeldig-formaat')
  const kid = own(header, 'kid')
  if (own(header, 'alg') !== 'ES256' || own(header, 'typ') !== 'JWT') throw new LicenseError('ongeldig-formaat')
  if (typeof kid !== 'string' || !KID_PATTERN.test(kid)) throw new LicenseError('ongeldig-formaat')
  return { kid }
}

// ---------------------------------------------------------------------------------------------
// Claims (spec §2.3)

const isString = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max
const isNameList = (v: unknown, max: number): v is string[] =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && NAME.test(x))
const isSeconds = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

function readClaims(payload: Record<string, unknown>, nowSec: number, issuer: string): LicenseClaims {
  const fail = () => new LicenseError('ongeldige-claims')
  const sub = own(payload, 'sub')
  const tid = own(payload, 'tid')
  const apps = own(payload, 'apps')
  const tier = own(payload, 'tier')
  const deviceMode = own(payload, 'deviceMode')
  const features = own(payload, 'features')
  const iat = own(payload, 'iat')
  const exp = own(payload, 'exp')
  const graceUntil = own(payload, 'graceUntil')

  if (own(payload, 'iss') !== issuer) throw fail()
  if (!isString(sub, 128) || !isString(tid, 128)) throw fail()
  if (!isNameList(apps, 32) || !isNameList(features, 64)) throw fail()
  if (typeof tier !== 'string' || !NAME.test(tier)) throw fail()
  if (typeof deviceMode !== 'string') throw fail()
  if (!isSeconds(iat) || !isSeconds(exp) || !isSeconds(graceUntil)) throw fail()
  // Een token "van de toekomst" wijst op een verkeerde klok of een vervalsing; 5 minuten speling.
  if (iat > nowSec + CLOCK_SKEW) throw fail()
  // De looptijd begrenzen: ook een gelekte tekensleutel kan zo geen token van een jaar maken
  // die na een noodrotatie in een oude app blijft werken. `exp` vóór `iat` mag (spec §5.2).
  if (exp > iat + MAX_VALIDITY + CLOCK_SKEW) throw fail()
  if (graceUntil < exp || graceUntil > exp + MAX_GRACE) throw fail()

  // Een nieuw object met alleen de gekende claims: andere claims worden genegeerd, nooit
  // doorgegeven (voorwaartse compatibiliteit en geen ongewilde gegevens in de app).
  return {
    sub,
    tid,
    apps: [...apps],
    tier,
    // Onbekend = `shared` (fail closed), zoals resolveDevicePolicy in @binnenzak/core (ADR-0007).
    deviceMode: deviceMode === 'personal' ? 'personal' : 'shared',
    features: [...features],
    iat,
    exp,
    graceUntil,
  }
}

// ---------------------------------------------------------------------------------------------

export interface VerifyOptions {
  /** De vertrouwde sleutels; alleen een resultaat van `parseJwks` (of `TRUSTED_JWKS`). */
  jwks: TrustedJwks
  /** Klok in milliseconden; standaard Date.now. */
  now?: () => number
  /** Alleen voor tests: een andere uitgever. */
  issuer?: string
  /** De aangemelde identiteit, zodra die bestaat (spec §3.4). */
  expected?: { sub?: string; tid?: string }
}

/**
 * Verifieert een licentietoken (spec §2.4) en geeft de claims terug. Gooit `LicenseError`.
 * Kent geen state: een verlopen token is hier nog geldig, `licenseState` beslist wat ze mag.
 */
export async function verifyLicenseToken(token: string, options: VerifyOptions): Promise<LicenseClaims> {
  const { jwks, now = Date.now, issuer = LICENSE_ISSUER, expected } = options
  // 1. Lengte en tekenset, vóór elke decodering.
  if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH || !TOKEN_SHAPE.test(token)) {
    throw new LicenseError('ongeldig-formaat')
  }
  const [headerPart, payloadPart, signaturePart] = token.split('.')
  // 2. Header strikt.
  const { kid } = readHeader(headerPart)
  // De handtekening moet exact 64 bytes (r‖s, IEEE P1363) zijn. Een DER-handtekening is een
  // fout van de tekenkant (#18), geen aanval, maar we nemen ze niet stil aan.
  const signature = base64urlDecode(signaturePart)
  if (signature.length !== 64) throw new LicenseError('ongeldig-formaat')
  // 3. Sleutel op kid, alleen uit de meegebouwde JWKS.
  const key = await importTrustedKey(jwks, kid)
  // 4. Handtekening over de ASCII-tekst van header en payload, zoals RFC 7515 voorschrijft.
  let valid = false
  try {
    const data = new TextEncoder().encode(`${headerPart}.${payloadPart}`)
    valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, data)
  } catch {
    // Geen crypto.subtle (geen secure context) of een interne fout: dan is geen enkele token geldig.
    valid = false
  }
  if (!valid) throw new LicenseError('ongeldige-handtekening')
  // 5. Pas na de handtekening de payload interpreteren: niet-ondertekende invoer raakt zo
  //    nooit de claimlogica.
  const claims = readClaims(decodeJsonObject(payloadPart), Math.floor(now() / 1000), issuer)
  // 6. Toepassingsregels: een token van een andere persoon of organisatie telt niet.
  if (expected?.sub !== undefined && expected.sub !== claims.sub) throw new LicenseError('andere-gebruiker')
  if (expected?.tid !== undefined && expected.tid !== claims.tid) throw new LicenseError('andere-gebruiker')
  return claims
}
