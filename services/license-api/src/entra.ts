/*
 * Validatie van het Entra ID-access token (#18, #96, spec licentie-API §3.1, E1–E20).
 *
 * Geen eigen cryptografie: de RS256-handtekening controleert WebCrypto (RSASSA-PKCS1-v1_5 met
 * SHA-256). Zelfgeschreven is alleen formaatcode: de vorm van het token, base64url (hergebruikt
 * uit @binnenzak/license), JSON en de claimregels. Waarom geen JWT-bibliotheek (bv. `jose`): we
 * hebben precies één algoritme, één uitgever en een vaste lijst headervelden nodig; elke
 * bibliotheek brengt opties mee (andere algoritmes, `jku`, `jwk` in de header) die we dan net
 * moeten uitschakelen. Deze afweging vraagt een menselijke security-review (tier kritiek).
 *
 * Privacy (ADR-0001, ADR-0005): het resultaat bevat alleen `tid`, `oid`, `roles` en `exp`. Een
 * Entra-token bevat ook naam, e-mail, UPN en IP-adres; die worden nooit gelezen en bestaan na
 * de validatie niet meer. Het token zelf wordt nooit gelogd, bewaard of doorgestuurd.
 */
import { base64urlDecode } from '@binnenzak/license'
import { ApiError } from './http'
import { GUID } from './config'

/** Het enige domein dat de API zelf aanspreekt buiten de database (spec §7.4). */
export const MICROSOFT_JWKS_URL = 'https://login.microsoftonline.com/common/discovery/v2.0/keys'

const CLOCK_SKEW = 300
const JWKS_TTL_MS = 24 * 60 * 60 * 1000
const JWKS_REFETCH_MS = 5 * 60 * 1000
const JWKS_COLD_RETRY_MS = 10 * 1000
const JWKS_TIMEOUT_MS = 5000
/** De JWKS van Microsoft is enkele KB; meer lezen we niet in. */
const JWKS_MAX_BYTES = 256 * 1024
const MAX_TOKEN_BYTES = 8192
const MIN_RSA_BITS = 2048

const TOKEN_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const KID = /^[A-Za-z0-9_-]{1,128}$/
const HEADER_FIELDS = new Set(['typ', 'alg', 'kid', 'x5t'])

export interface EntraIdentity {
  tid: string
  oid: string
  roles: string[]
  exp: number
}

export interface EntraVerifierOptions {
  audience: string
  fetch: typeof fetch
  /** Klok in milliseconden. */
  now: () => number
}

const invalid = () => new ApiError(401, 'ongeldig-sso-token')
const unavailable = () => new ApiError(503, 'tijdelijk-niet-beschikbaar')
const utf8 = new TextDecoder('utf-8', { fatal: true })

const own = (obj: Record<string, unknown>, key: string): unknown =>
  Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined

function decodeObject(segment: string): Record<string, unknown> {
  let value: unknown
  try {
    value = JSON.parse(utf8.decode(base64urlDecode(segment)))
  } catch {
    throw invalid()
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid()
  return value as Record<string, unknown>
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v)

// ---------------------------------------------------------------------------------------------
// JWKS van Microsoft

interface CachedKey {
  kid: string
  key: CryptoKey
}

function rsaBits(n: string): number {
  let bytes: Uint8Array
  try {
    bytes = base64urlDecode(n)
  } catch {
    return 0
  }
  let i = 0
  while (i < bytes.length && bytes[i] === 0) i++
  if (i === bytes.length) return 0
  return (bytes.length - i - 1) * 8 + (32 - Math.clz32(bytes[i]))
}

/**
 * Parst de JWKS van Microsoft als onbetrouwbare invoer: alleen RSA-sleutels voor handtekeningen,
 * met een geldige kid en minstens 2048 bits. Een ongeldige sleutel wordt overgeslagen, niet
 * gebruikt. Geïmporteerd met alleen `n` en `e` (nooit `x5c`): zo vertrouwen we geen certificaat-
 * keten die we niet controleren.
 */
async function importJwks(json: unknown): Promise<CachedKey[]> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('jwks')
  const list = own(json as Record<string, unknown>, 'keys')
  if (!Array.isArray(list) || list.length > 100) throw new Error('jwks')
  const result: CachedKey[] = []
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue
    const k = raw as Record<string, unknown>
    const kid = own(k, 'kid')
    const n = own(k, 'n')
    const e = own(k, 'e')
    const use = own(k, 'use')
    if (own(k, 'kty') !== 'RSA' || (use !== undefined && use !== 'sig')) continue
    if (typeof kid !== 'string' || !KID.test(kid) || typeof n !== 'string' || typeof e !== 'string') continue
    // Waarom zelf de lengte tellen: WebCrypto importeert ook een sleutel van 1024 bits zonder klagen.
    if (rsaBits(n) < MIN_RSA_BITS) continue
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        { kty: 'RSA', n, e, alg: 'RS256', ext: false },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      )
      result.push({ kid, key })
    } catch {
      continue
    }
  }
  return result
}

async function readLimited(response: Response): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > JWKS_MAX_BYTES) {
      void reader.cancel().catch(() => {})
      throw new Error('jwks')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    bytes.set(c, offset)
    offset += c.byteLength
  }
  return utf8.decode(bytes)
}

// ---------------------------------------------------------------------------------------------

export interface EntraVerifier {
  /** Valideert `Authorization` en geeft de identiteit terug. Gooit ApiError 401 of 503. */
  verify(authorization: string | null): Promise<EntraIdentity>
}

export function createEntraVerifier(options: EntraVerifierOptions): EntraVerifier {
  const { audience, now } = options
  // Cache per isolate (spec §3.1 stap 3). Een cache in de database zou de sleutels voor elke
  // isolate delen, maar maakt de database een plek waar iemand een eigen sleutel kan plaatsen.
  let keys: CachedKey[] | null = null
  let fetchedAt = -Infinity
  let lastAttempt = -Infinity
  // De lopende fetch, gedeeld door alle requests van deze isolate (#96). Waarom: zonder delen
  // kreeg bij een koude start elk gelijktijdig request behalve het eerste een 503, omdat de
  // begrenzing (één poging per 10 s) al door de eerste opgebruikt was. Delen verhoogt het aantal
  // fetches niet: wie wacht, start er geen.
  let inflight: Promise<void> | null = null

  function refresh(): Promise<void> {
    if (inflight !== null) return inflight
    lastAttempt = now()
    inflight = doRefresh().finally(() => {
      inflight = null
    })
    return inflight
  }

  /** Gooit nooit: een mislukte poging laat `keys` ongewijzigd. */
  async function doRefresh(): Promise<void> {
    let response: Response
    try {
      response = await options.fetch(MICROSOFT_JWKS_URL, {
        method: 'GET',
        redirect: 'error',
        credentials: 'omit',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(JWKS_TIMEOUT_MS),
      })
      if (!response.ok) throw new Error('jwks')
      const parsed = await importJwks(JSON.parse(await readLimited(response)))
      keys = parsed
      fetchedAt = now()
    } catch {
      // Een mislukte poging houdt de oude cache (de API blijft werken met de gekende sleutels).
      return
    }
  }

  async function findKey(kid: string): Promise<CryptoKey | null> {
    const t = now()
    if (keys === null || t - fetchedAt > JWKS_TTL_MS) {
      // Een storing bij Microsoft mag geen stroom van requests van ons naar Microsoft veroorzaken:
      // bij een lege cache hoogstens één poging per 10 s, anders één per 5 minuten. Een verouderde
      // cache blijft bruikbaar als het vernieuwen mislukt (beschikbaarheid, spec §1 punt 4).
      // Loopt er al een fetch, dan wachten we daarop, ook binnen de wachttijd: die fetch telt al
      // als de poging van dit venster.
      const wait = keys === null ? JWKS_COLD_RETRY_MS : JWKS_REFETCH_MS
      if (inflight !== null || t - lastAttempt >= wait) await refresh()
      if (keys === null) throw unavailable()
    }
    let found = keys.find((k) => k.kid === kid)
    if (!found && (inflight !== null || t - lastAttempt >= JWKS_REFETCH_MS)) {
      // Onbekende kid: Microsoft roteert sleutels. Eén keer opnieuw ophalen, hoogstens één keer
      // per 5 minuten, zodat verzonnen kids geen fetch-flood veroorzaken (E16). Loopt er al een
      // fetch (bv. door een gelijktijdig request met dezelfde nieuwe kid), dan delen we die.
      await refresh()
      found = keys?.find((k) => k.kid === kid)
    }
    return found ? found.key : null
  }

  async function verify(authorization: string | null): Promise<EntraIdentity> {
    // 1. Vorm, vóór elke decodering.
    if (authorization === null || !authorization.startsWith('Bearer ')) throw invalid()
    const token = authorization.slice('Bearer '.length)
    if (token.length > MAX_TOKEN_BYTES || !TOKEN_SHAPE.test(token)) throw invalid()
    const [h, p, s] = token.split('.') as [string, string, string]

    // 2. Header: een allowlist. `alg` controleren, maar nooit gebruiken om het algoritme te
    // kiezen: zo zijn `none` en HS256 met de publieke sleutel als geheim uitgesloten (E13). `jku`,
    // `jwk`, `x5u`, `x5c` en `crit` zouden ons een sleutel of regels van de aanvaller opdringen;
    // `nonce` wijst op een Graph-token, dat wij niet kunnen en niet mogen valideren (E14).
    const header = decodeObject(h)
    const fields = Object.keys(header)
    if (fields.some((f) => !HEADER_FIELDS.has(f))) throw invalid()
    if (own(header, 'alg') !== 'RS256') throw invalid()
    const typ = own(header, 'typ')
    if (typ !== undefined && typ !== 'JWT') throw invalid()
    const x5t = own(header, 'x5t')
    if (x5t !== undefined && (typeof x5t !== 'string' || !KID.test(x5t))) throw invalid()
    const kid = own(header, 'kid')
    if (typeof kid !== 'string' || !KID.test(kid)) throw invalid()

    // 3 en 4. Sleutel en handtekening.
    const key = await findKey(kid)
    if (!key) throw invalid()
    let signature: Uint8Array<ArrayBuffer>
    try {
      signature = base64urlDecode(s)
    } catch {
      throw invalid()
    }
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(`${h}.${p}`))
    if (!ok) throw invalid()

    // 5. Pas na de handtekening de payload lezen. Alleen via `own`, nooit kopiëren.
    const payload = decodeObject(p)
    if (own(payload, 'ver') !== '2.0') throw invalid()
    // Exact onze client-ID, als string. Een array (meerdere audiences) of Graph weigeren (E4, E5):
    // een Graph-token dat per vergissing hier belandt, mag nooit iets openen.
    if (own(payload, 'aud') !== audience) throw invalid()
    // De client die het token aanvroeg (azp, de v2-claim), moet onze eigen app zijn (#96, E20).
    // Waarom: `aud` zegt alleen voor wie het token bestemd is. Elke andere multitenant-app die
    // toestemming krijgt voor `license.read` (bv. via consent-phishing bij een gebruiker of
    // beheerder), kan een token met onze aud aanvragen en daarmee seats en de audit lezen. Alleen
    // azp onderscheidt die app van de onze. De SPA en de API delen één app-registratie
    // (architectuur §6.2), dus azp is exact ENTRA_AUDIENCE. Bewust geen terugval op `appid`: dat
    // is een v1-claim, en een v2-token zonder azp is niet wat Entra voor een gedelegeerde
    // aanvraag uitgeeft. Krijgt de SPA ooit een eigen registratie, dan komt hier een aparte
    // configuratiewaarde, nooit een lijst die "ook" andere apps toelaat.
    if (own(payload, 'azp') !== audience) throw invalid()
    const tid = own(payload, 'tid')
    const oid = own(payload, 'oid')
    if (typeof tid !== 'string' || !GUID.test(tid) || typeof oid !== 'string' || !GUID.test(oid)) throw invalid()
    // De issuer hoort bij dezelfde tid: zo kan een token van tenant A zich niet als tenant B voordoen (E2).
    if (own(payload, 'iss') !== `https://login.microsoftonline.com/${tid}/v2.0`) throw invalid()
    const exp = own(payload, 'exp')
    const nbf = own(payload, 'nbf')
    const iat = own(payload, 'iat')
    if (!isInt(exp) || !isInt(nbf) || !isInt(iat)) throw invalid()
    const nowSec = Math.floor(now() / 1000)
    if (exp <= nowSec - CLOCK_SKEW || nbf > nowSec + CLOCK_SKEW || iat > nowSec + CLOCK_SKEW) throw invalid()
    // Een gedelegeerd token met onze scope. Een app-only token (zonder scp) vertegenwoordigt geen
    // gebruiker en mag dus geen seat bezetten (E7).
    const scp = own(payload, 'scp')
    if (typeof scp !== 'string' || scp.length > 1024 || !scp.split(' ').includes('license.read')) throw invalid()
    const rolesRaw = own(payload, 'roles')
    let roles: string[] = []
    if (rolesRaw !== undefined) {
      if (!Array.isArray(rolesRaw) || rolesRaw.length > 64 || !rolesRaw.every((r) => typeof r === 'string' && r.length <= 128)) throw invalid()
      roles = [...(rolesRaw as string[])]
    }
    // Een nieuw object met alleen deze vier velden (P4): de rest van de claims verdwijnt hier.
    return { tid, oid, roles, exp }
  }

  return { verify }
}
