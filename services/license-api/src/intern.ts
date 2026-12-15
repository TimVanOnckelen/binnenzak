/*
 * Het interne endpoint voor de meldingsdienst (#20, ADR-0013 punt 2, B-27).
 *
 * `GET /v1/intern/staffels` geeft per tenant met een huidig abonnement alleen aggregaten: staffel,
 * grens, aantal actieve gebruikers en de staffelstatus. De licentie-API verstuurt zelf niets
 * (ADR-0013 punt 1, ADR-0005 ongewijzigd); de aparte meldingsdienst (#101) haalt dit dagelijks op.
 *
 * Privacy (ADR-0001, ADR-0005, ADR-0013):
 * - het antwoord wordt veld voor veld opgebouwd, met precies vijf sleutels per tenant. Nooit een
 *   `oid`, de Entra-`tid`, een seat-ID of een auditregel;
 * - `tenantRef` is de interne, random `tenants.id`, niet de Entra-`tid`: een tweede dienst hoeft
 *   de Entra-tenant van een klant niet te kennen.
 *
 * Authenticatie: een dienstsleutel (`Authorization: Bearer <sleutel>`), geen Entra-token. Geen
 * eigen cryptografie: HMAC-SHA-256 uit WebCrypto, zie `checkServiceKey`.
 */
import { base64urlEncode } from '@binnenzak/license'
import { ApiError } from './http'
import type { Repository } from './db/repository'
import { INACTIVE_AFTER_DAYS } from './admin'
import { addDays, isoDate, subscriptionStatus } from './token'
import { tierLimit, tierStatus, type TierStatus } from './tiers'

const SERVICE_KEY = /^[A-Za-z0-9_-]{43}$/
const TENANT_REF = /^t_[A-Za-z0-9_-]{22}$/

export interface TierAggregate {
  tenantRef: string
  tier: string
  tierLimit: number | null
  active: number
  tierStatus: TierStatus
}

export interface TierAggregatesResponse {
  date: string
  tenants: TierAggregate[]
  nextCursor: string | null
}

/**
 * HMAC-SHA-256 van de sleutel onder LOG_PEPPER, met het domeinvoorvoegsel `dienst:`. Waarom het
 * voorvoegsel: dezelfde pepper dient ook voor de logs (`log:`) en de rate limiting (`rl:`, `ip:`);
 * zo kan een digest uit het ene domein nooit gelijk zijn aan een uit het andere.
 */
export async function serviceKeyDigest(pepperKey: CryptoKey, key: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign('HMAC', pepperKey, new TextEncoder().encode(`dienst:${key}`)))
}

/** Een korte, niet-omkeerbare referentie naar de sleutel, voor de bucket van de rate limiting. */
export function serviceKeyRef(digest: Uint8Array): string {
  return base64urlEncode(digest.slice(0, 16))
}

/**
 * Vergelijkt twee digests van 32 bytes in constante tijd (XOR over alle bytes, geen vroege
 * return). Waarom ook al vergelijken we HMAC's: dan lekt de looptijd zelfs niet hoeveel bytes van
 * de HMAC overeenkomen. Dat is geen eigen cryptografie, alleen de vergelijking.
 */
function equalDigest(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== 32 || b.length !== 32) return false
  let diff = 0
  for (let i = 0; i < 32; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/**
 * Gooit `401 ongeldig-sso-token` als de header geen geldige dienstsleutel draagt. Dezelfde code
 * als bij een slecht Entra-token: zo weet wie probeert niet of het formaat of de sleutel fout was,
 * en verandert de clientlogica (`@binnenzak/license`) niet.
 */
export async function checkServiceKey(pepperKey: CryptoKey, expected: Uint8Array, authorization: string | null): Promise<void> {
  const invalid = () => new ApiError(401, 'ongeldig-sso-token')
  if (authorization === null || !authorization.startsWith('Bearer ')) throw invalid()
  const presented = authorization.slice('Bearer '.length)
  // Een Entra-token (drie delen met punten) valt hier al af: het is nooit 43 tekens zonder punt.
  if (!SERVICE_KEY.test(presented)) throw invalid()
  if (!equalDigest(await serviceKeyDigest(pepperKey, presented), expected)) throw invalid()
}

/**
 * Het staffeloverzicht. `cursor` is de laatste `tenantRef` van de vorige pagina.
 *
 * Alleen tenants met een huidig abonnement dat niet `verlopen` is (bouwplan #20 §10: na de gratie
 * is er geen staffel meer om te melden). Dezelfde regel als `subscriptionStatus`, in de code en
 * niet in de SQL, zodat er één definitie van "verlopen" is. De pagina kan daardoor korter zijn dan
 * `limit`; `nextCursor` volgt de gelezen rijen, niet de getoonde, zodat er niets overgeslagen wordt.
 */
export async function listTierAggregates(repo: Repository, nowSec: number, limit: number, cursor: string | undefined): Promise<TierAggregatesResponse> {
  if (cursor !== undefined && !TENANT_REF.test(cursor)) throw new ApiError(400, 'ongeldig-verzoek')
  const today = isoDate(nowSec)
  const rows = await repo.tierAggregates(today, addDays(today, -INACTIVE_AFTER_DAYS), cursor ?? null, limit + 1)
  const scanned = rows.slice(0, limit)
  const tenants: TierAggregate[] = []
  for (const r of scanned) {
    if (subscriptionStatus({ endsOn: r.endsOn, status: r.status }, nowSec) === 'verlopen') continue
    const grens = tierLimit(r.tier)
    // Expliciet veld voor veld: een nieuw veld in de repository kan zo nooit vanzelf mee naar buiten.
    tenants.push({ tenantRef: r.tenantId, tier: r.tier, tierLimit: grens, active: r.active, tierStatus: tierStatus(r.active, grens) })
  }
  return { date: today, tenants, nextCursor: rows.length > limit ? scanned[scanned.length - 1].tenantId : null }
}
