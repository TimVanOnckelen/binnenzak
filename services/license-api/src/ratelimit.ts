/*
 * Rate limiting (#18, spec licentie-API §7.2, R1–R4).
 *
 * Twee lagen, zonder nieuwe leverancier:
 * 1. vóór de tokenvalidatie, per isolate in het geheugen, per HMAC van het IP-adres. Zwak (elke
 *    isolate telt apart), maar het beschermt de dure stappen (JWKS ophalen, RSA) tegen een
 *    eenvoudige flood;
 * 2. na de tokenvalidatie, in de database, per (tenant, oid), met vaste vensters van een uur.
 *
 * Privacy: het IP-adres wordt nooit bewaard, gelogd of in de database gezet; alleen een HMAC met
 * LOG_PEPPER leeft kort in het geheugen van de isolate (R4). Ook de bucket in `rate_limits` is
 * een HMAC: zo staat er geen tweede kopie van de oid in een tabel die niemand nodig heeft om te
 * lezen.
 */
import { base64urlEncode } from '@binnenzak/license'
import { ApiError } from './http'
import type { Repository } from './db/repository'

export const IP_LIMIT_PER_MINUTE = 30
export const TOKEN_LIMIT_PER_HOUR = 20
export const ADMIN_LIMIT_PER_HOUR = 300
/** De meldingsdienst haalt één keer per dag een paar pagina's op; 60 per uur is ruim (#20). */
export const SERVICE_LIMIT_PER_HOUR = 60
/**
 * Begrenst het geheugen van de isolate. Daarboven verdwijnt de teller die het langst niets meer
 * zag (LRU), niet alle tellers (#96). Waarom: met `clear()` kon wie meer dan 10.000 adressen
 * gebruikt, ook de teller van een al geblokkeerd IP wissen. Restrisico: wie binnen één minuut meer
 * dan 10.000 verschillende IP's inzet, kan nog altijd tellers verdringen; de databaselimiet per
 * (tenant, oid) na de tokenvalidatie blijft de tweede laag (spec §7.2).
 */
export const MAX_TRACKED_IPS = 10_000

async function hmac(key: CryptoKey, text: string): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)))
  return base64urlEncode(mac.slice(0, 16))
}

const tooMany = (retryAfter: number) => new ApiError(429, 'te-veel-verzoeken', { 'Retry-After': String(Math.max(1, Math.ceil(retryAfter))) })

export interface IpLimiter {
  /** Gooit 429 als dit IP te veel requests deed. `null`: IP onbekend, geen limiet (zie README). */
  check(ip: string | null): Promise<void>
  /** Aantal bijgehouden tellers (alleen een getal, geen sleutels): voor de tests van de begrenzing. */
  trackedCount(): number
}

export function createIpLimiter(pepperKey: CryptoKey, now: () => number): IpLimiter {
  const windows = new Map<string, { start: number; count: number }>()
  return {
    async check(ip) {
      // Zonder IP geen gedeelde teller: anders kan één aanvaller iedereen buitensluiten
      // (beschikbaarheid, spec §1 punt 4). De databaselimiet na de validatie blijft gelden.
      if (ip === null || ip === '') return
      const key = await hmac(pepperKey, `ip:${ip}`)
      const minute = Math.floor(now() / 60_000) * 60
      const entry = windows.get(key)
      // Een Map behoudt de invoegvolgorde: verwijderen en opnieuw toevoegen zet deze sleutel
      // achteraan, dus de eerste sleutel is altijd de minst recente. O(1), geen dependency.
      // Ook een request dat 429 krijgt, maakt de teller recent: zo blijft net een actieve
      // aanvaller het langst bijgehouden.
      if (entry) windows.delete(key)
      else if (windows.size >= MAX_TRACKED_IPS) {
        const oldest = windows.keys().next()
        if (!oldest.done) windows.delete(oldest.value)
      }
      if (!entry || entry.start !== minute) {
        windows.set(key, { start: minute, count: 1 })
        return
      }
      entry.count++
      windows.set(key, entry)
      if (entry.count > IP_LIMIT_PER_MINUTE) throw tooMany(minute + 60 - now() / 1000)
    },
    trackedCount: () => windows.size,
  }
}

/**
 * Laag 2 voor het interne endpoint: per dienstsleutel. `keyRef` is al een HMAC van de sleutel; de
 * bucket is daar nog eens een HMAC van, zodat `rate_limits` niets bevat waarmee je de sleutel
 * kunt controleren.
 */
export async function checkServiceLimit(repo: Repository, pepperKey: CryptoKey, keyRef: string, nowSec: number): Promise<void> {
  const windowStart = Math.floor(nowSec / 3600) * 3600
  const bucket = `intern:${await hmac(pepperKey, `rl:dienst:${keyRef}`)}`
  const count = await repo.hitRateLimit(bucket, windowStart)
  if (count > SERVICE_LIMIT_PER_HOUR) throw tooMany(windowStart + 3600 - nowSec)
}

/** Laag 2: per (tenant, oid) in de database. `kind` scheidt het token-endpoint van beheer. */
export async function checkUserLimit(
  repo: Repository,
  pepperKey: CryptoKey,
  kind: 'token' | 'admin',
  tenantId: string,
  oid: string,
  nowSec: number,
): Promise<void> {
  const limit = kind === 'token' ? TOKEN_LIMIT_PER_HOUR : ADMIN_LIMIT_PER_HOUR
  const windowStart = Math.floor(nowSec / 3600) * 3600
  const bucket = `${kind}:${await hmac(pepperKey, `rl:${tenantId}:${oid}`)}`
  const count = await repo.hitRateLimit(bucket, windowStart)
  if (count > limit) throw tooMany(windowStart + 3600 - nowSec)
}
