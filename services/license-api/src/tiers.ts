/*
 * Staffels en staffelstatus (#20, B-11, B-29, ADR-0013 punt 1).
 *
 * Een vaste tabel in de code, geen kolom in de database: B-29 legt de staffels vast, en een
 * wijziging hoort in een review, niet in een rij die iemand stil kan aanpassen. Een staffel die
 * hier niet staat (bv. een pilot), geeft `onbekend`: zo verzint de API nooit een grens, en stuurt
 * de meldingsdienst geen mail (B-29).
 *
 * De status is alleen informatie voor de beheerder en voor de meldingsdienst. Ze blokkeert nooit
 * iemand (B-11, ADR-0005 punt 5): `POST /v1/token` kijkt er niet naar.
 */

export const TIERS: Readonly<Record<string, number>> = Object.freeze({ 'tot-25': 25, 'tot-100': 100, 'tot-500': 500 })

export type TierStatus = 'binnen' | 'overschreden' | 'zwaar-overschreden' | 'onbekend'

/** De grens van een staffel, of null als de staffel niet in de tabel staat. */
export function tierLimit(tier: string): number | null {
  // Object.hasOwn: `constructor` of `__proto__` mogen nooit als staffel gelden.
  return Object.hasOwn(TIERS, tier) ? TIERS[tier] : null
}

/**
 * `binnen` tot en met de grens; `zwaar-overschreden` vanaf +25%, in gehele getallen
 * (`actief × 4 ≥ grens × 5`, B-29) zodat er geen afrondingsfout van een kommagetal in kan sluipen;
 * daartussen `overschreden`.
 */
export function tierStatus(active: number, limit: number | null): TierStatus {
  if (!Number.isSafeInteger(active) || active < 0) throw new RangeError('aantal')
  if (limit === null) return 'onbekend'
  if (active <= limit) return 'binnen'
  return active * 4 >= limit * 5 ? 'zwaar-overschreden' : 'overschreden'
}

/** Voor `GET /v1/tenant`: zonder abonnement geen grens en geen status (null). */
export function subscriptionTierStatus(sub: { tier: string } | null, active: number): { tierLimit: number | null; tierStatus: TierStatus } | null {
  if (sub === null) return null
  const limit = tierLimit(sub.tier)
  return { tierLimit: limit, tierStatus: tierStatus(active, limit) }
}
