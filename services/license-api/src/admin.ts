/*
 * Beheer-endpoints (#18, spec licentie-API §4.3–§4.6, T1–T10).
 *
 * Tenantisolatie (spec §3.3): elke functie krijgt de interne tenant-ID uit het gevalideerde token
 * (via de router), nooit uit het request. Een seat van een andere tenant geeft 404, net als een
 * onbestaand ID: geen onderscheid, dus geen enumeratie (T7).
 *
 * Privacy: de antwoorden bevatten alleen de `oid` (pseudoniem). De browser van de beheerder zoekt
 * daarmee zelf de naam op in Graph (ADR-0005, #25); de API doet dat nooit en heeft er geen rechten voor.
 */
import { ApiError } from './http'
import type { AuditCursor, AuditRow, Repository, SeatRow, Tenant } from './db/repository'
import { SEAT_ID } from './validate'
import { addDays, bounds, isoDate, subscriptionStatus } from './token'
import { subscriptionTierStatus } from './tiers'

/**
 * Na zoveel dagen zonder activiteit is een seat `inactief` (ADR-0005 punt 4). De grens is
 * `last_active_on < vandaag − 30`: vrij op dag 31 (B-28). De simulator `docs/seats.html` volgt
 * deze regel (SL8 bewaakt dat).
 */
export const INACTIVE_AFTER_DAYS = 30

export type SeatStatus = 'actief' | 'inactief' | 'vrijgegeven'

/** Afgeleide status (spec §5.4). `today` = JJJJ-MM-DD. */
export function seatStatus(seat: Pick<SeatRow, 'lastActiveOn' | 'releasedOn'>, today: string): SeatStatus {
  if (seat.releasedOn !== null && seat.releasedOn >= seat.lastActiveOn) return 'vrijgegeven'
  if (seat.lastActiveOn < addDays(today, -INACTIVE_AFTER_DAYS)) return 'inactief'
  return 'actief'
}

function seatJson(seat: SeatRow, today: string) {
  return { id: seat.id, userId: seat.userId, assignedOn: seat.assignedOn, lastActiveOn: seat.lastActiveOn, status: seatStatus(seat, today) }
}

/**
 * Waarom het ID de random sorteersleutel is en niet de autoincrement-`id` (#20, spec §5.2): een
 * oplopend ID verraadt de volgorde van de inserts, en dus of een `seat-bezet` (alleen de dag)
 * vóór of na een vrijgave op de minuut gebeurde. Zo staat er nergens in het antwoord een ordinale
 * waarde.
 */
function auditJson(a: AuditRow) {
  return {
    id: `a_${a.sortKey}`,
    at: a.at,
    actorUserId: a.actorUserId,
    action: a.action,
    seatId: a.seatId,
    subjectUserId: a.subjectUserId,
  }
}

export async function getTenant(repo: Repository, tenant: Tenant, nowSec: number) {
  const today = isoDate(nowSec)
  const sub = await repo.currentSubscription(tenant.id, today)
  const seats = await repo.countSeats(tenant.id, addDays(today, -INACTIVE_AFTER_DAYS))
  // "Actief" is exact seatStatus(...) === 'actief' (countSeats gebruikt dezelfde regel, SL7). Alleen
  // informatie voor de beheerder: niemand wordt op basis hiervan geblokkeerd (B-11).
  const tier = subscriptionTierStatus(sub, seats.active)
  return {
    tenantId: tenant.externalTenantId,
    provider: tenant.provider,
    deviceMode: tenant.deviceMode,
    subscription:
      sub === null
        ? null
        : {
            tier: sub.tier,
            apps: sub.apps,
            features: sub.features,
            startsOn: sub.startsOn,
            endsOn: sub.endsOn,
            status: subscriptionStatus(sub, nowSec),
            graceUntil: isoDate(bounds(sub.endsOn).graceEnd),
            tierLimit: tier === null ? null : tier.tierLimit,
          },
    seats,
    tierStatus: tier === null ? null : tier.tierStatus,
  }
}

const badCursor = () => new ApiError(400, 'ongeldig-verzoek')

export async function listSeats(repo: Repository, tenant: Tenant, nowSec: number, limit: number, cursor: string | undefined) {
  // De cursor is het laatste seat-ID van de vorige pagina. Ondoorzichtig voor de client, maar
  // wel gecontroleerd: een cursor die geen seat-ID is, is een ongeldig verzoek.
  if (cursor !== undefined && !SEAT_ID.test(cursor)) throw badCursor()
  const rows = await repo.listSeats(tenant.id, cursor ?? null, limit + 1)
  const page = rows.slice(0, limit)
  const today = isoDate(nowSec)
  return { seats: page.map((s) => seatJson(s, today)), nextCursor: rows.length > limit ? page[page.length - 1].id : null }
}

export async function releaseSeat(repo: Repository, tenant: Tenant, actorOid: string, seatId: string, nowSec: number, at: string) {
  const today = isoDate(nowSec)
  const seat = await repo.releaseSeat(tenant.id, seatId, actorOid, today, at)
  if (seat === null) throw new ApiError(404, 'niet-gevonden')
  return seatJson(seat, today)
}

/** Auditcursor: `JJJJMMDDHHmm_<sort_key>` van de laatste regel. Een oude numerieke cursor is ongeldig (AU4). */
const AUDIT_CURSOR = /^([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})_([A-Za-z0-9_-]{22})$/

export function encodeAuditCursor(row: Pick<AuditRow, 'at' | 'sortKey'>): string {
  // `at` is altijd JJJJ-MM-DDTHH:mm:00Z (gecontroleerd bij het lezen): alleen de cijfers tot de minuut.
  return `${row.at.slice(0, 16).replace(/[-T:]/g, '')}_${row.sortKey}`
}

export function decodeAuditCursor(cursor: string): AuditCursor {
  const m = AUDIT_CURSOR.exec(cursor)
  if (!m) throw badCursor()
  const at = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`
  // Alleen een bestaand tijdstip: 2027-02-30 of 25:00 is een ongeldig verzoek, geen lege pagina.
  const ms = Date.parse(at)
  if (Number.isNaN(ms) || new Date(ms).toISOString().replace(/\.000Z$/, 'Z') !== at) throw badCursor()
  return { at, sortKey: m[6] }
}

export async function listAudit(repo: Repository, tenant: Tenant, limit: number, cursor: string | undefined) {
  const before = cursor === undefined ? null : decodeAuditCursor(cursor)
  const rows = await repo.listAudit(tenant.id, before, limit + 1)
  const page = rows.slice(0, limit)
  return { entries: page.map(auditJson), nextCursor: rows.length > limit ? encodeAuditCursor(page[page.length - 1]) : null }
}
