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
import type { AuditRow, Repository, SeatRow, Tenant } from './db/repository'
import { SEAT_ID } from './validate'
import { addDays, bounds, isoDate, subscriptionStatus } from './token'

/** Na zoveel dagen zonder activiteit is een seat `inactief` (ADR-0005 punt 4). */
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

function auditJson(a: AuditRow) {
  return {
    id: `a_${String(a.id).padStart(12, '0')}`,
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
          },
    seats,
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

export async function listAudit(repo: Repository, tenant: Tenant, limit: number, cursor: string | undefined) {
  let before: number | null = null
  if (cursor !== undefined) {
    if (!/^[1-9][0-9]{0,14}$/.test(cursor)) throw badCursor()
    before = Number(cursor)
  }
  const rows = await repo.listAudit(tenant.id, before, limit + 1)
  const page = rows.slice(0, limit)
  return { entries: page.map(auditJson), nextCursor: rows.length > limit ? String(page[page.length - 1].id) : null }
}
