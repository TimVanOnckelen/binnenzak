/*
 * Configuratie van het Edge Script (#18, spec licentie-API §9).
 *
 * Fail closed: ontbreekt er één waarde, of is ze ongeldig, dan geeft elk request 503 en logt de
 * API alleen de naam van die variabele (nooit de waarde: dat kan een secret zijn). Waarom niet
 * met standaardwaarden verder: een API zonder audience zou elk Entra-token aanvaarden, een API
 * zonder origins zou CORS openzetten of alles weigeren zonder dat iemand het merkt.
 */
import { base64urlDecode } from '@binnenzak/license'

export const CONFIG_NAMES = ['ENTRA_AUDIENCE', 'ALLOWED_ORIGINS', 'LICENSE_SIGNING_JWK', 'LOG_PEPPER'] as const
export type ConfigName = (typeof CONFIG_NAMES)[number] | 'DATABASE_URL' | 'DATABASE_TOKEN'

export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export interface Config {
  entraAudience: string
  allowedOrigins: readonly string[]
  /** De privé-JWK als tekst; sign.ts parst en controleert hem. */
  signingJwk: string
  /** 32 bytes uit LOG_PEPPER. */
  logPepper: Uint8Array<ArrayBuffer>
}

export type ConfigResult = { ok: true; config: Config } | { ok: false; missing: ConfigName }

/** Alleen https-origins zonder pad, exact zoals de browser ze in `Origin` zet. */
function parseOrigins(value: string): string[] | null {
  const list = value.split(',').map((o) => o.trim())
  if (list.length === 0 || list.length > 8) return null
  for (const o of list) {
    let url: URL
    try {
      url = new URL(o)
    } catch {
      return null
    }
    if (url.protocol !== 'https:' || url.origin !== o) return null
  }
  return list
}

export function loadConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult {
  const get = (name: string) => {
    const v = env[name]
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
  }
  const audience = get('ENTRA_AUDIENCE')
  // De client-ID van een app-registratie is een GUID. Een URI (api://...) zou betekenen dat de
  // app-registratie geen v2-tokens uitgeeft (accessTokenAcceptedVersion 2, spec §3.1).
  if (audience === null || !GUID.test(audience)) return { ok: false, missing: 'ENTRA_AUDIENCE' }
  const originsRaw = get('ALLOWED_ORIGINS')
  const origins = originsRaw === null ? null : parseOrigins(originsRaw)
  if (origins === null) return { ok: false, missing: 'ALLOWED_ORIGINS' }
  const jwk = get('LICENSE_SIGNING_JWK')
  if (jwk === null) return { ok: false, missing: 'LICENSE_SIGNING_JWK' }
  const pepperRaw = get('LOG_PEPPER')
  let pepper: Uint8Array<ArrayBuffer> | null = null
  try {
    pepper = pepperRaw === null ? null : base64urlDecode(pepperRaw)
  } catch {
    pepper = null
  }
  // 32 bytes: minstens zo lang als de uitvoer van SHA-256, zodat de HMAC niet zwakker is dan de hash.
  if (pepper === null || pepper.length !== 32) return { ok: false, missing: 'LOG_PEPPER' }
  return { ok: true, config: { entraAudience: audience, allowedOrigins: origins, signingJwk: jwk, logPepper: pepper } }
}
