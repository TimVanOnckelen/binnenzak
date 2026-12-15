/*
 * Logging zonder persoonsgegevens (#18, spec licentie-API §7.1, P3).
 *
 * Waarom een whitelist van sleutels en waarden, en geen vrije logfunctie: een log belandt bij de
 * host (Bunny), met een bewaartermijn die we niet volledig beheersen (Q-03 vraag 4). Alles wat
 * er niet expliciet in mag (headers, token, body, query, IP, oid, Entra-tid, seat-ID's, claims,
 * foutboodschappen van derden) kan er zo technisch niet in. Elke waarde wordt hier opnieuw
 * gecontroleerd, ook al komt ze van onze eigen code.
 */
import { ROUTES } from './routes'
import { CONFIG_NAMES, SERVICE_KEY_NAME, type ConfigName } from './config'

export type LogSink = (line: string) => void

export interface RequestLog {
  /** Unix-tijd in seconden. */
  t: number
  m: string
  /** Routesjabloon of `?`, nooit het echte pad. */
  r: string
  s: number
  ms: number
  /** Gepseudonimiseerde tenant (HMAC), of afwezig vóór de tenantcontrole. */
  tr?: string
  /** Alleen bij een onverwachte fout: het type (e.name), nooit de boodschap. */
  e?: string
}

const METHODS = new Set(['GET', 'POST', 'OPTIONS', 'PUT', 'PATCH', 'DELETE', 'HEAD'])
const TEMPLATES = new Set(ROUTES.map((r) => r.template))
const KNOWN_CONFIG = new Set<string>([...CONFIG_NAMES, 'DATABASE_URL', 'DATABASE_TOKEN', SERVICE_KEY_NAME])

const int = (v: unknown, max: number) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : 0)

export function formatRequestLog(entry: RequestLog): string {
  const line: Record<string, string | number> = {
    t: int(entry.t, 2 ** 40),
    m: METHODS.has(entry.m) ? entry.m : '?',
    r: TEMPLATES.has(entry.r) ? entry.r : '?',
    s: int(entry.s, 599),
    ms: int(entry.ms, 3_600_000),
  }
  if (typeof entry.tr === 'string' && /^[0-9a-f]{12}$/.test(entry.tr)) line.tr = entry.tr
  // Een naam als `TypeError` of `DatabaseUnavailable`; nooit e.message (kan invoer citeren).
  if (typeof entry.e === 'string' && /^[A-Za-z]{1,40}$/.test(entry.e)) line.e = entry.e
  return JSON.stringify(line)
}

/** De logregel bij een ontbrekende of ongeldige configuratie: alleen de naam (spec §9). */
export function formatConfigLog(t: number, name: ConfigName): string {
  return JSON.stringify({ t: int(t, 2 ** 40), cfg: KNOWN_CONFIG.has(name) ? name : '?' })
}

/** Alleen het type van een fout, nooit de boodschap of de stack. */
export function errorName(e: unknown): string {
  const name = e instanceof Error ? e.name : typeof e
  return /^[A-Za-z]{1,40}$/.test(name) ? name : 'Error'
}

/**
 * De tenantreferentie: de eerste 12 hextekens van HMAC-SHA-256(tenants.id) met LOG_PEPPER.
 * Waarom een HMAC en niet het ID zelf: wie alleen de logs heeft (de host), kan een logregel zo
 * niet aan een tenant in de database koppelen, maar wij kunnen wel requests van dezelfde tenant
 * groeperen bij een incident.
 */
export async function tenantRef(pepperKey: CryptoKey, tenantId: string): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', pepperKey, new TextEncoder().encode(`log:${tenantId}`)))
  return [...mac.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function importPepper(pepper: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  // Niet exporteerbaar: de pepper kan zo niet per vergissing uit het geheugen geserialiseerd worden.
  return crypto.subtle.importKey('raw', pepper, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}
