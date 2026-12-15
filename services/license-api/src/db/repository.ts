/*
 * Toegang tot de database van het controlevlak (#18, spec licentie-API §5).
 *
 * Waarom een eigen interface boven een kleine SQL-driver: de productiedatabase (Bunny Database)
 * is nog niet geverifieerd (spec open vraag 3). Tests draaien op node:sqlite, productie later op
 * Bunny of Scaleway, met dezelfde queries en dezelfde controles.
 *
 * Beveiligingskeuzes:
 * - elke methode die tenantgegevens leest of schrijft, vraagt `tenantId` als verplicht argument,
 *   en elke query filtert erop. De router haalt die uit het gevalideerde token, nooit uit het
 *   request (tenantisolatie, spec §3.3, T7);
 * - elke gebruikers-ID (user_id, actor_user_id, subject_user_id) gaat door dezelfde GUID-controle
 *   als de `oid` (P5). Een GUID kan geen `@`, spatie of naam bevatten: zo kan er technisch geen
 *   naam of e-mailadres in die kolommen;
 * - alleen geparametriseerde queries, nooit tekst uit een request in de SQL;
 * - wat uit de database komt, is ook onbetrouwbaar: de vorm wordt bij het lezen gecontroleerd.
 */
import { MIGRATIONS, SCHEMA_MIGRATIONS_TABLE, type Migration } from './migrations'
import { base64urlEncode } from '@binnenzak/license'
import { GUID } from '../config'

export type SqlValue = string | number | null

/** De kleinste driver die we nodig hebben. Een productiedriver gooit DatabaseUnavailable bij een verbindingsfout. */
export interface SqlDriver {
  all<T extends Record<string, SqlValue>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>
  /** Voert `fn` uit in één transactie: alles of niets. */
  transaction<T>(fn: (tx: SqlDriver) => Promise<T>): Promise<T>
}

/** De database is niet bereikbaar: de API antwoordt 503 (spec §6). */
export class DatabaseUnavailable extends Error {
  constructor() {
    super('database-niet-bereikbaar')
    this.name = 'DatabaseUnavailable'
  }
}

/** Een waarde die niet in de database mag (P5) of een rij die niet klopt. */
export class InvalidData extends Error {
  constructor() {
    super('ongeldige-gegevens')
    this.name = 'InvalidData'
  }
}

export type DeviceMode = 'personal' | 'shared'

export interface Tenant {
  id: string
  provider: 'entra'
  externalTenantId: string
  deviceMode: DeviceMode
}

export interface Subscription {
  tier: string
  apps: string[]
  features: string[]
  startsOn: string
  endsOn: string
  status: 'actief' | 'opgezegd'
}

export interface SeatRow {
  id: string
  userId: string
  assignedOn: string
  lastActiveOn: string
  releasedOn: string | null
}

export type AuditAction = 'seat-bezet' | 'seat-vrijgegeven' | 'seat-verwijderd'

export interface AuditRow {
  /** Random, 22 tekens base64url (migratie v2). Het publieke ID is `a_` + deze sleutel. */
  sortKey: string
  at: string
  actorUserId: string | null
  action: AuditAction
  seatId: string | null
  subjectUserId: string | null
}

export interface AuditCursor {
  at: string
  sortKey: string
}

export interface SeatCounts {
  active: number
  inactive: number
  released: number
}

/** Eén rij van het staffeloverzicht: alleen aggregaten, nooit een oid of seat (ADR-0013 punt 2). */
export interface TierAggregateRow {
  tenantId: string
  tier: string
  /** Van het huidige abonnement; alleen om verlopen abonnementen weg te filteren, niet voor buiten. */
  endsOn: string
  status: 'actief' | 'opgezegd'
  active: number
}

export interface CleanupCutoffs {
  /** Seats met last_active_on hiervoor worden verwijderd (vandaag − 90 dagen). */
  seatsBefore: string
  /** Auditregels met `at` hiervoor worden verwijderd (13 maanden). */
  auditBefore: string
  /** Rate-limitvensters hiervoor worden verwijderd (1 uur). */
  rateLimitBefore: number
  /** Tijdstip voor de auditregel `seat-verwijderd`. */
  at: string
}

export interface Repository {
  migrate(): Promise<void>
  findTenant(provider: 'entra', externalTenantId: string): Promise<Tenant | null>
  currentSubscription(tenantId: string, today: string): Promise<Subscription | null>
  /** Bezet of verlengt de seat (spec §4.1 stap 4). Auditregel alleen bij een nieuwe of vrijgegeven seat. */
  occupySeat(tenantId: string, userId: string, today: string, at: string): Promise<void>
  countSeats(tenantId: string, inactiveBefore: string): Promise<SeatCounts>
  listSeats(tenantId: string, afterId: string | null, limit: number): Promise<SeatRow[]>
  /** null als de seat niet in deze tenant bestaat. */
  releaseSeat(tenantId: string, seatId: string, actorUserId: string, today: string, at: string): Promise<SeatRow | null>
  /**
   * Nieuwste eerst: `at` aflopend, binnen dezelfde `at` op de random `sort_key` aflopend.
   * `before` is de laatste regel van de vorige pagina (cursor).
   */
  listAudit(tenantId: string, before: AuditCursor | null, limit: number): Promise<AuditRow[]>
  /**
   * Staffeloverzicht over **alle** tenants (#20, ADR-0013): per tenant met een huidig abonnement het
   * aantal actieve seats. De enige query die buiten één tenant leest om iets naar buiten te geven.
   * Alleen voor `GET /v1/intern/staffels` (dienstsleutel); nooit gebruiken in een beheer-endpoint.
   * Gesorteerd op `tenants.id` (random), `afterTenantId` is de cursor.
   */
  tierAggregates(today: string, inactiveBefore: string, afterTenantId: string | null, limit: number): Promise<TierAggregateRow[]>
  /** Verhoogt de teller van een venster en geeft de nieuwe stand. De bucket is al gepseudonimiseerd. */
  hitRateLimit(bucket: string, windowStart: number): Promise<number>
  /**
   * Bewaartermijnen (spec §5.3). Bewust over alle tenants heen: dit is de systeemtaak, niet een
   * request van een tenant, en ze leest geen gegevens terug naar buiten.
   */
  cleanup(cutoffs: CleanupCutoffs): Promise<void>
}

// ---------------------------------------------------------------------------------------------

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
const MINUTE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:00Z$/
const NAME = /^[a-z0-9-]{1,32}$/
const INTERNAL_ID = /^t_[A-Za-z0-9_-]{22}$/
const SEAT_ID = /^s_[A-Za-z0-9_-]{22}$/
const BUCKET = /^[A-Za-z0-9_:-]{1,128}$/
const SORT_KEY = /^[A-Za-z0-9_-]{22}$/
/** Hoeveel regels zonder sort_key er per keer aangevuld worden (§5.5: een request niet lang ophouden). */
const FILL_BATCH = 500
const ACTIONS = new Set<AuditAction>(['seat-bezet', 'seat-vrijgegeven', 'seat-verwijderd'])

/** P5: alleen een GUID in kleine letters mag een gebruikers-ID zijn. */
export function assertUserId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !GUID.test(value)) throw new InvalidData()
}

function check(ok: boolean): void {
  if (!ok) throw new InvalidData()
}

/** Een willekeurig ID: prefix + 16 random bytes in base64url (22 tekens). Geen afgeleide van de oid. */
export function randomId(prefix: 't_' | 's_' | 'sub_' | ''): string {
  return prefix + base64urlEncode(crypto.getRandomValues(new Uint8Array(16)))
}

function parseNameList(text: unknown, max: number): string[] {
  check(typeof text === 'string')
  let value: unknown
  try {
    value = JSON.parse(text as string)
  } catch {
    throw new InvalidData()
  }
  check(Array.isArray(value) && value.length <= max && value.every((x) => typeof x === 'string' && NAME.test(x)))
  return [...(value as string[])]
}

type Row = Record<string, SqlValue>

function toSeat(r: Row): SeatRow {
  check(typeof r.id === 'string' && SEAT_ID.test(r.id))
  assertUserId(r.user_id)
  check(typeof r.assigned_on === 'string' && DATE.test(r.assigned_on))
  check(typeof r.last_active_on === 'string' && DATE.test(r.last_active_on))
  check(r.released_on === null || (typeof r.released_on === 'string' && DATE.test(r.released_on)))
  return {
    id: r.id as string,
    userId: r.user_id as string,
    assignedOn: r.assigned_on as string,
    lastActiveOn: r.last_active_on as string,
    releasedOn: r.released_on as string | null,
  }
}

function toAudit(r: Row): AuditRow {
  check(typeof r.sort_key === 'string' && SORT_KEY.test(r.sort_key))
  check(typeof r.at === 'string' && MINUTE.test(r.at))
  check(typeof r.action === 'string' && ACTIONS.has(r.action as AuditAction))
  if (r.actor_user_id !== null) assertUserId(r.actor_user_id)
  if (r.subject_user_id !== null) assertUserId(r.subject_user_id)
  check(r.seat_id === null || (typeof r.seat_id === 'string' && SEAT_ID.test(r.seat_id)))
  return {
    sortKey: r.sort_key as string,
    at: r.at as string,
    actorUserId: r.actor_user_id as string | null,
    action: r.action as AuditAction,
    seatId: r.seat_id as string | null,
    subjectUserId: r.subject_user_id as string | null,
  }
}

const SEAT_COLUMNS = 'id, user_id, assigned_on, last_active_on, released_on'

export class SqlRepository implements Repository {
  private readonly db: SqlDriver
  private readonly migrations: readonly Migration[]

  constructor(db: SqlDriver, migrations: readonly Migration[] = MIGRATIONS) {
    this.db = db
    this.migrations = migrations
  }

  async migrate(): Promise<void> {
    await this.db.run(SCHEMA_MIGRATIONS_TABLE)
    const done = new Set((await this.db.all<{ version: number }>('SELECT version FROM schema_migrations')).map((r) => r.version))
    for (const m of this.migrations) {
      if (done.has(m.version)) continue
      await this.db.transaction(async (tx) => {
        // Opnieuw kijken binnen de transactie: een andere isolate kan de migratie intussen
        // toegepast hebben, en `ALTER TABLE … ADD COLUMN` heeft geen `IF NOT EXISTS`.
        if ((await tx.all('SELECT version FROM schema_migrations WHERE version = ?', [m.version])).length > 0) return
        for (const sql of m.statements) await tx.run(sql)
        await tx.run('INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)', [m.version, new Date().toISOString()])
      })
    }
  }

  async findTenant(provider: 'entra', externalTenantId: string): Promise<Tenant | null> {
    if (!GUID.test(externalTenantId)) return null
    const rows = await this.db.all('SELECT id, device_mode FROM tenants WHERE provider = ? AND external_tenant_id = ?', [provider, externalTenantId])
    if (rows.length === 0) return null
    const r = rows[0]
    check(typeof r.id === 'string' && INTERNAL_ID.test(r.id))
    check(r.device_mode === 'personal' || r.device_mode === 'shared')
    return { id: r.id as string, provider, externalTenantId, deviceMode: r.device_mode as DeviceMode }
  }

  async currentSubscription(tenantId: string, today: string): Promise<Subscription | null> {
    check(DATE.test(today))
    const rows = await this.db.all(
      `SELECT tier, apps, features, starts_on, ends_on, status FROM subscriptions
       WHERE tenant_id = ? AND starts_on <= ? ORDER BY starts_on DESC, id DESC LIMIT 1`,
      [tenantId, today],
    )
    if (rows.length === 0) return null
    const r = rows[0]
    check(typeof r.tier === 'string' && NAME.test(r.tier))
    check(typeof r.starts_on === 'string' && DATE.test(r.starts_on) && typeof r.ends_on === 'string' && DATE.test(r.ends_on))
    check(r.status === 'actief' || r.status === 'opgezegd')
    return {
      tier: r.tier as string,
      apps: parseNameList(r.apps, 32),
      features: parseNameList(r.features, 64),
      startsOn: r.starts_on as string,
      endsOn: r.ends_on as string,
      status: r.status as 'actief' | 'opgezegd',
    }
  }

  async occupySeat(tenantId: string, userId: string, today: string, at: string): Promise<void> {
    assertUserId(userId)
    check(DATE.test(today) && MINUTE.test(at))
    await this.db.transaction(async (tx) => {
      const before = await tx.all('SELECT id, released_on FROM seats WHERE tenant_id = ? AND user_id = ?', [tenantId, userId])
      // Upsert en geen INSERT na SELECT: twee isolates die tegelijk de eerste aanmelding van
      // dezelfde gebruiker verwerken, botsen zo niet op de UNIQUE-sleutel.
      const rows = await tx.all(
        `INSERT INTO seats (id, tenant_id, user_id, assigned_on, last_active_on, released_on)
         VALUES (?, ?, ?, ?, ?, NULL)
         ON CONFLICT (tenant_id, user_id) DO UPDATE SET
           last_active_on = max(last_active_on, excluded.last_active_on),
           released_on = NULL
         RETURNING id`,
        [randomId('s_'), tenantId, userId, today, today],
      )
      check(rows.length === 1 && typeof rows[0].id === 'string')
      // Een gewone verlenging schrijft geen auditregel: geen gebruikspatronen bijhouden (ADR-0005).
      if (before.length === 0 || before[0].released_on !== null) {
        await this.insertAudit(tx, tenantId, at, null, 'seat-bezet', rows[0].id as string, userId)
      }
    })
  }

  async countSeats(tenantId: string, inactiveBefore: string): Promise<SeatCounts> {
    check(DATE.test(inactiveBefore))
    const rows = await this.db.all(
      `SELECT
         coalesce(sum(CASE WHEN released_on IS NOT NULL AND released_on >= last_active_on THEN 1 ELSE 0 END), 0) AS released,
         coalesce(sum(CASE WHEN (released_on IS NULL OR released_on < last_active_on) AND last_active_on < ? THEN 1 ELSE 0 END), 0) AS inactive,
         coalesce(sum(CASE WHEN (released_on IS NULL OR released_on < last_active_on) AND last_active_on >= ? THEN 1 ELSE 0 END), 0) AS active
       FROM seats WHERE tenant_id = ?`,
      [inactiveBefore, inactiveBefore, tenantId],
    )
    const r = rows[0] ?? {}
    const n = (v: SqlValue | undefined) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0)
    return { active: n(r.active), inactive: n(r.inactive), released: n(r.released) }
  }

  async listSeats(tenantId: string, afterId: string | null, limit: number): Promise<SeatRow[]> {
    check(Number.isSafeInteger(limit) && limit >= 1 && limit <= 501)
    check(afterId === null || SEAT_ID.test(afterId))
    const rows = await this.db.all(`SELECT ${SEAT_COLUMNS} FROM seats WHERE tenant_id = ? AND id > ? ORDER BY id LIMIT ?`, [tenantId, afterId ?? '', limit])
    return rows.map(toSeat)
  }

  async releaseSeat(tenantId: string, seatId: string, actorUserId: string, today: string, at: string): Promise<SeatRow | null> {
    assertUserId(actorUserId)
    check(SEAT_ID.test(seatId) && DATE.test(today) && MINUTE.test(at))
    return this.db.transaction(async (tx) => {
      const rows = await tx.all(`SELECT ${SEAT_COLUMNS} FROM seats WHERE tenant_id = ? AND id = ?`, [tenantId, seatId])
      if (rows.length === 0) return null
      const seat = toSeat(rows[0])
      // Idempotent (T8): een al vrijgegeven seat blijft ongewijzigd, zonder nieuwe auditregel.
      if (seat.releasedOn !== null && seat.releasedOn >= seat.lastActiveOn) return seat
      await tx.run('UPDATE seats SET released_on = ? WHERE tenant_id = ? AND id = ?', [today, tenantId, seatId])
      await this.insertAudit(tx, tenantId, at, actorUserId, 'seat-vrijgegeven', seatId, seat.userId)
      return { ...seat, releasedOn: today }
    })
  }

  async listAudit(tenantId: string, before: AuditCursor | null, limit: number): Promise<AuditRow[]> {
    check(Number.isSafeInteger(limit) && limit >= 1 && limit <= 201)
    check(before === null || (MINUTE.test(before.at) && SORT_KEY.test(before.sortKey)))
    const columns = 'sort_key, at, actor_user_id, action, seat_id, subject_user_id'
    // In één transactie: eerst de regels van deze tenant zonder sort_key aanvullen (rollback naar
    // code van vóór v2), dan lezen. Zo kan een gelijktijdige insert van oudere code geen regel
    // zonder sleutel in de pagina zetten, en hoeft de cursor geen NULL te kennen.
    return this.db.transaction(async (tx) => {
      await this.fillSortKeys(tx, tenantId, Number.POSITIVE_INFINITY)
      const rows =
        before === null
          ? await tx.all(`SELECT ${columns} FROM audit_log WHERE tenant_id = ? ORDER BY at DESC, sort_key DESC LIMIT ?`, [tenantId, limit])
          : await tx.all(
              `SELECT ${columns} FROM audit_log
               WHERE tenant_id = ? AND (at < ? OR (at = ? AND sort_key < ?))
               ORDER BY at DESC, sort_key DESC LIMIT ?`,
              [tenantId, before.at, before.at, before.sortKey, limit],
            )
      return rows.map(toAudit)
    })
  }

  /**
   * Vult ontbrekende sort_keys aan met random waarden uit WebCrypto. `tenantId` null: alle tenants
   * (alleen voor de opruiming, een systeemtaak). `max` begrenst het aantal regels.
   * Idempotent: `AND sort_key IS NULL` overschrijft nooit een sleutel die een ander request al zette.
   */
  private async fillSortKeys(tx: SqlDriver, tenantId: string | null, max: number): Promise<void> {
    let done = 0
    while (done < max) {
      const rows =
        tenantId === null
          ? await tx.all('SELECT id FROM audit_log WHERE sort_key IS NULL LIMIT ?', [FILL_BATCH])
          : await tx.all('SELECT id FROM audit_log WHERE tenant_id = ? AND sort_key IS NULL LIMIT ?', [tenantId, FILL_BATCH])
      for (const r of rows) {
        check(typeof r.id === 'number')
        await tx.run('UPDATE audit_log SET sort_key = ? WHERE id = ? AND sort_key IS NULL', [randomId(''), r.id])
      }
      done += rows.length
      if (rows.length < FILL_BATCH) return
    }
  }

  async tierAggregates(today: string, inactiveBefore: string, afterTenantId: string | null, limit: number): Promise<TierAggregateRow[]> {
    check(DATE.test(today) && DATE.test(inactiveBefore) && Number.isSafeInteger(limit) && limit >= 1 && limit <= 501)
    check(afterTenantId === null || INTERNAL_ID.test(afterTenantId))
    // Eén query per pagina. "Huidig abonnement" en "actief" zijn exact dezelfde regels als
    // currentSubscription en countSeats (SL7 bewaakt dat). Alleen aggregaten komen terug.
    const rows = await this.db.all(
      `SELECT t.id AS tenant_id, s.tier AS tier, s.ends_on AS ends_on, s.status AS status,
         (SELECT count(*) FROM seats se
          WHERE se.tenant_id = t.id
            AND (se.released_on IS NULL OR se.released_on < se.last_active_on)
            AND se.last_active_on >= ?) AS active
       FROM tenants t
       JOIN subscriptions s ON s.id = (
         SELECT s2.id FROM subscriptions s2
         WHERE s2.tenant_id = t.id AND s2.starts_on <= ?
         ORDER BY s2.starts_on DESC, s2.id DESC LIMIT 1)
       WHERE t.id > ?
       ORDER BY t.id
       LIMIT ?`,
      [inactiveBefore, today, afterTenantId ?? '', limit],
    )
    return rows.map((r) => {
      check(typeof r.tenant_id === 'string' && INTERNAL_ID.test(r.tenant_id))
      check(typeof r.tier === 'string' && NAME.test(r.tier))
      check(typeof r.ends_on === 'string' && DATE.test(r.ends_on))
      check(r.status === 'actief' || r.status === 'opgezegd')
      check(typeof r.active === 'number' && Number.isSafeInteger(r.active) && r.active >= 0)
      return { tenantId: r.tenant_id as string, tier: r.tier as string, endsOn: r.ends_on as string, status: r.status as 'actief' | 'opgezegd', active: r.active as number }
    })
  }

  async hitRateLimit(bucket: string, windowStart: number): Promise<number> {
    check(BUCKET.test(bucket) && Number.isSafeInteger(windowStart))
    const rows = await this.db.all(
      `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT (bucket, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
      [bucket, windowStart],
    )
    const count = rows[0]?.count
    check(typeof count === 'number')
    return count as number
  }

  async cleanup(c: CleanupCutoffs): Promise<void> {
    check(DATE.test(c.seatsBefore) && MINUTE.test(c.at) && Number.isSafeInteger(c.rateLimitBefore))
    await this.db.transaction(async (tx) => {
      // In porties: een grote achterstand mag één request niet lang ophouden.
      const old = await tx.all('SELECT id, tenant_id, user_id FROM seats WHERE last_active_on < ? ORDER BY id LIMIT 500', [c.seatsBefore])
      for (const r of old) {
        await tx.run('DELETE FROM seats WHERE id = ?', [r.id])
        await this.insertAudit(tx, r.tenant_id as string, c.at, null, 'seat-verwijderd', r.id as string, r.user_id as string)
      }
      await tx.run('DELETE FROM audit_log WHERE at < ?', [c.auditBefore])
      await tx.run('DELETE FROM rate_limits WHERE window_start < ?', [c.rateLimitBefore])
      // Na een rollback schreef oudere code regels zonder sort_key (spec §5.5). Hoogstens een
      // portie per keer; listAudit vult de rest van een tenant aan wanneer die gelezen wordt.
      await this.fillSortKeys(tx, null, FILL_BATCH)
    })
  }

  private async insertAudit(
    tx: SqlDriver,
    tenantId: string,
    at: string,
    actorUserId: string | null,
    action: AuditAction,
    seatId: string,
    subjectUserId: string,
  ): Promise<void> {
    if (actorUserId !== null) assertUserId(actorUserId)
    assertUserId(subjectUserId)
    check(MINUTE.test(at) && ACTIONS.has(action) && SEAT_ID.test(seatId))
    // sort_key: 16 random bytes (WebCrypto), geen afgeleide van tijd, volgorde of oid (spec §5.2).
    await tx.run('INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id, sort_key) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      tenantId,
      at,
      actorUserId,
      action,
      seatId,
      subjectUserId,
      randomId(''),
    ])
  }

  // -------------------------------------------------------------------------------------------
  // Beheer buiten de API (activatie is manueel, #25). Hier zodat de tests en het latere interne
  // script dezelfde controles gebruiken. Geen naam van de organisatie (spec §5.2).

  async createTenant(externalTenantId: string, deviceMode: DeviceMode, createdOn: string): Promise<string> {
    check(GUID.test(externalTenantId) && DATE.test(createdOn) && (deviceMode === 'personal' || deviceMode === 'shared'))
    const id = randomId('t_')
    await this.db.run('INSERT INTO tenants (id, provider, external_tenant_id, device_mode, created_on) VALUES (?, ?, ?, ?, ?)', [
      id,
      'entra',
      externalTenantId,
      deviceMode,
      createdOn,
    ])
    return id
  }

  async addSubscription(tenantId: string, s: Subscription, invoiceRef: string | null = null): Promise<void> {
    check(INTERNAL_ID.test(tenantId) && NAME.test(s.tier) && DATE.test(s.startsOn) && DATE.test(s.endsOn))
    check(s.apps.length <= 32 && s.apps.every((a) => NAME.test(a)) && s.features.length <= 64 && s.features.every((f) => NAME.test(f)))
    check(invoiceRef === null || /^[A-Z0-9-]{1,32}$/.test(invoiceRef))
    await this.db.run(
      'INSERT INTO subscriptions (id, tenant_id, tier, apps, features, starts_on, ends_on, status, invoice_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [randomId('sub_'), tenantId, s.tier, JSON.stringify(s.apps), JSON.stringify(s.features), s.startsOn, s.endsOn, s.status, invoiceRef],
    )
  }
}
