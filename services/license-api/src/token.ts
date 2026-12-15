/*
 * Termijnen van de licentietoken en de status van een abonnement (#18, spec licentie-API §4.1
 * stap 3 en §4.3, L1–L5, B-15).
 *
 * Alle tijden in seconden, UTC. Een abonnement eindigt op het einde van de dag `ends_on`
 * (23:59:59 UTC): wie tot en met 31/12 betaalt, mag die hele dag werken.
 */

export const DAY = 24 * 60 * 60
/** Hoogstens 7 dagen geldig (ADR-0005). */
export const MAX_VALIDITY = 7 * DAY
/** 14 dagen gratie (B-15). */
export const GRACE = 14 * DAY

export type SubscriptionStatus = 'actief' | 'gratie' | 'verlopen' | 'opgezegd'

export interface SubscriptionTerms {
  endsOn: string
  status: 'actief' | 'opgezegd'
}

/** Seconden op 00:00:00 UTC van een datum `JJJJ-MM-DD`. */
export function dayStart(date: string): number {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(date)
  if (!m) throw new Error('datum')
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  if (new Date(ms).toISOString().slice(0, 10) !== date) throw new Error('datum')
  return ms / 1000
}

/** Einde van de dag `ends_on` (E) en einde van de gratie (G). */
export function bounds(endsOn: string): { end: number; graceEnd: number } {
  const end = dayStart(endsOn) + DAY - 1
  return { end, graceEnd: end + GRACE }
}

export function isoDate(seconds: number): string {
  return new Date(seconds * 1000).toISOString().slice(0, 10)
}

/** `JJJJ-MM-DD` van `n` dagen voor/na `date`. */
export function addDays(date: string, n: number): string {
  return isoDate(dayStart(date) + n * DAY)
}

export type Terms = { ok: true; exp: number; graceUntil: number } | { ok: false }

/**
 * `exp` en `graceUntil` voor een token uitgegeven op `now` (spec §4.1 stap 3). `ok: false` =
 * `licentie-verlopen`: dan wordt er niets bezet of bijgewerkt.
 */
export function tokenTerms(sub: SubscriptionTerms, now: number): Terms {
  const { end, graceEnd } = bounds(sub.endsOn)
  if (now >= graceEnd || (sub.status === 'opgezegd' && now >= end)) return { ok: false }
  if (now < end) {
    const exp = Math.min(now + MAX_VALIDITY, end)
    return { ok: true, exp, graceUntil: Math.min(exp + GRACE, graceEnd) }
  }
  // E ≤ nu < G: de token start meteen in gratie (spec licentietoken §4.4).
  return { ok: true, exp: end, graceUntil: graceEnd }
}

/** De status die een beheerder ziet (spec §4.3). */
export function subscriptionStatus(sub: SubscriptionTerms, now: number): SubscriptionStatus {
  const { end, graceEnd } = bounds(sub.endsOn)
  if (now >= graceEnd) return 'verlopen'
  if (sub.status === 'opgezegd') return now >= end ? 'verlopen' : 'opgezegd'
  return now >= end ? 'gratie' : 'actief'
}
