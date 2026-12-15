import { describe, expect, it } from 'vitest'
import { InvalidData, SqlRepository } from './repository'
import { MIGRATIONS, type Migration } from './migrations'
import { createSqliteDriver } from './sqlite-node'

const TID = 'aaaaaaaa-0000-4000-8000-00000000000a'
const OID = '00000000-0000-4000-8000-000000000001'
const AT = '2027-03-15T10:00:00Z'

async function setup(migrations?: readonly Migration[]) {
  const driver = createSqliteDriver()
  const repo = new SqlRepository(driver, migrations)
  await repo.migrate()
  const tenant = await repo.createTenant(TID, 'personal', '2027-01-01')
  return { driver, repo, tenant }
}

describe('migraties (T11)', () => {
  it('zijn idempotent: twee keer toepassen verandert niets', async () => {
    const { driver, repo } = await setup()
    const before = driver.raw.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all()
    await repo.migrate()
    await new SqlRepository(driver).migrate()
    expect(driver.raw.prepare("SELECT name, sql FROM sqlite_master ORDER BY name").all()).toEqual(before)
    expect(driver.raw.prepare('SELECT version FROM schema_migrations').all()).toEqual([{ version: 1 }, { version: 2 }])
  })

  it('AU6: twee isolates die tegelijk migreren, botsen niet (ALTER TABLE heeft geen IF NOT EXISTS)', async () => {
    const driver = createSqliteDriver()
    await Promise.all([new SqlRepository(driver).migrate(), new SqlRepository(driver).migrate(), new SqlRepository(driver).migrate()])
    expect(driver.raw.prepare('SELECT version FROM schema_migrations').all()).toEqual([{ version: 1 }, { version: 2 }])
    const columns = (driver.raw.prepare('PRAGMA table_info(audit_log)').all() as { name: string }[]).map((c) => c.name)
    expect(columns.filter((c) => c === 'sort_key')).toHaveLength(1)
  })

  it('AU6: v2 voegt alleen de kolom sort_key en een index toe', () => {
    const v2 = MIGRATIONS.find((m) => m.version === 2)!
    expect(v2.statements).toHaveLength(2)
    expect(v2.statements[0]).toMatch(/^ALTER TABLE audit_log ADD COLUMN sort_key TEXT$/)
    expect(v2.statements[1]).toMatch(/^CREATE INDEX IF NOT EXISTS audit_tenant_at ON audit_log \(tenant_id, at, sort_key\)$/)
  })

  it('een schema op v1 met bestaande auditregels migreert naar v2, en de regels krijgen een sorteersleutel', async () => {
    const driver = createSqliteDriver()
    const v1 = new SqlRepository(driver, MIGRATIONS.filter((m) => m.version === 1))
    await v1.migrate()
    const tenant = await v1.createTenant(TID, 'personal', '2027-01-01')
    driver.raw
      .prepare("INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id) VALUES (?, ?, NULL, 'seat-bezet', NULL, ?)")
      .run(tenant, '2027-03-15T00:00:00Z', OID)
    const repo = new SqlRepository(driver)
    await repo.migrate()
    const [entry] = await repo.listAudit(tenant, null, 10)
    expect(entry.sortKey).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('zijn alleen additief: geen DROP, RENAME of kolomwijziging', () => {
    for (const m of MIGRATIONS) {
      for (const sql of m.statements) {
        expect(sql).not.toMatch(/\bDROP\b/i)
        expect(sql).not.toMatch(/\bRENAME\b/i)
        if (/\bALTER\s+TABLE\b/i.test(sql)) expect(sql).toMatch(/^\s*ALTER\s+TABLE\s+\w+\s+ADD\s+COLUMN\b/i)
        expect(sql).not.toMatch(/^\s*(DELETE|UPDATE|INSERT)\b/i)
      }
    }
  })

  it('hebben oplopende, unieke versies', () => {
    const versions = MIGRATIONS.map((m) => m.version)
    expect(versions).toEqual([...versions].sort((a, b) => a - b))
    expect(new Set(versions).size).toBe(versions.length)
  })

  it('een oudere versie van de code werkt tegen een nieuwer (additief) schema', async () => {
    // Simuleer een latere migratie die een kolom en een tabel toevoegt, en draai dan de huidige code.
    const later: Migration = {
      version: 2,
      statements: ['ALTER TABLE seats ADD COLUMN later_kolom TEXT', 'CREATE TABLE IF NOT EXISTS later_tabel (id TEXT PRIMARY KEY) STRICT'],
    }
    const { driver, tenant } = await setup([...MIGRATIONS, later])
    const oldCode = new SqlRepository(driver)
    await oldCode.migrate()
    await oldCode.occupySeat(tenant, OID, '2027-03-15', AT)
    const seats = await oldCode.listSeats(tenant, null, 10)
    expect(seats).toHaveLength(1)
    expect(seats[0].userId).toBe(OID)
  })

  it('alle tabellen zijn STRICT', async () => {
    const { driver } = await setup()
    const tables = driver.raw.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as {
      name: string
      sql: string
    }[]
    expect(tables.map((t) => t.name).sort()).toEqual(['audit_log', 'rate_limits', 'schema_migrations', 'seats', 'subscriptions', 'tenants'])
    for (const t of tables) expect(t.sql, t.name).toMatch(/\)\s*STRICT$/)
  })
})

describe('geen persoonsgegevens in het schema (P2)', () => {
  it('geen kolom die naar een naam, e-mail, IP, adres of telefoon verwijst', async () => {
    const { driver } = await setup()
    // sqlite_sequence is een interne tabel van SQLite (AUTOINCREMENT), met een kolom `name` = tabelnaam.
    const tables = driver.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]
    const forbidden = /name|naam|mail|upn|(^|_)ip($|_)|address|adres|phone|telefoon/i
    let columns = 0
    for (const { name } of tables) {
      for (const col of driver.raw.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]) {
        expect(col.name, `${name}.${col.name}`).not.toMatch(forbidden)
        columns++
      }
    }
    expect(columns).toBeGreaterThan(20)
  })
})

describe('GUID-controle op gebruikers-ID\'s (P5)', () => {
  const invalid = ['jana.peeters@voorbeeld.test', 'Jana Peeters', '00000000-0000-4000-8000-00000000000A', '', ' 00000000-0000-4000-8000-000000000001']

  it.each(invalid)('occupySeat weigert user_id %j', async (value) => {
    const { repo, tenant, driver } = await setup()
    await expect(repo.occupySeat(tenant, value, '2027-03-15', AT)).rejects.toBeInstanceOf(InvalidData)
    expect(driver.raw.prepare('SELECT count(*) AS n FROM seats').get()).toEqual({ n: 0 })
  })

  it.each(invalid)('releaseSeat weigert actor_user_id %j', async (value) => {
    const { repo, tenant } = await setup()
    await repo.occupySeat(tenant, OID, '2027-03-15', AT)
    const [seat] = await repo.listSeats(tenant, null, 1)
    await expect(repo.releaseSeat(tenant, seat.id, value, '2027-03-15', AT)).rejects.toBeInstanceOf(InvalidData)
  })

  it('een rij met een ongeldige subject_user_id wordt bij het lezen geweigerd', async () => {
    const { repo, tenant, driver } = await setup()
    driver.raw
      .prepare('INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id) VALUES (?, ?, NULL, ?, NULL, ?)')
      .run(tenant, AT, 'seat-bezet', 'iemand@voorbeeld.test')
    await expect(repo.listAudit(tenant, null, 10)).rejects.toBeInstanceOf(InvalidData)
  })
})

describe('auditvolgorde zonder ordinale waarde (#20, spec §5.2)', () => {
  const user = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`

  it('AU2: de sorteersleutel is random (16 bytes, base64url) en loopt niet op met de insert', async () => {
    const { repo, tenant, driver } = await setup()
    for (let i = 0; i < 40; i++) await repo.occupySeat(tenant, user(i), '2027-03-15', '2027-03-15T00:00:00Z')
    const rows = driver.raw.prepare('SELECT sort_key FROM audit_log ORDER BY id').all() as { sort_key: string }[]
    const keys = rows.map((r) => r.sort_key)
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(new Set(keys).size).toBe(40)
    // Willekeurig: de volgorde van de inserts is niet de volgorde van de sleutels.
    expect(keys).not.toEqual([...keys].sort())
    expect(keys).not.toEqual([...keys].sort().reverse())
  })

  it('sorteert op at aflopend, en binnen dezelfde at op sort_key aflopend', async () => {
    const { repo, tenant } = await setup()
    for (let i = 0; i < 10; i++) await repo.occupySeat(tenant, user(i), '2027-03-15', '2027-03-15T00:00:00Z')
    for (let i = 10; i < 15; i++) await repo.occupySeat(tenant, user(i), '2027-03-16', '2027-03-16T00:00:00Z')
    const entries = await repo.listAudit(tenant, null, 100)
    const pairs = entries.map((e) => [e.at, e.sortKey] as const)
    const sorted = [...pairs].sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? 1 : -1) : a[0] < b[0] ? 1 : -1))
    expect(pairs).toEqual(sorted)
    expect(entries.slice(0, 5).every((e) => e.at === '2027-03-16T00:00:00Z')).toBe(true)
  })

  it('AU3: cursor over 250 regels met dezelfde at: geen dubbels, geen ontbrekende', async () => {
    const { repo, tenant } = await setup()
    for (let i = 0; i < 250; i++) await repo.occupySeat(tenant, user(i), '2027-03-15', '2027-03-15T00:00:00Z')
    const seen: string[] = []
    let before: { at: string; sortKey: string } | null = null
    let pages = 0
    for (;;) {
      const rows = await repo.listAudit(tenant, before, 100)
      if (rows.length === 0) break
      pages++
      seen.push(...rows.map((r) => r.subjectUserId as string))
      const last = rows[rows.length - 1]
      before = { at: last.at, sortKey: last.sortKey }
    }
    expect(pages).toBe(3)
    expect(seen).toHaveLength(250)
    expect(new Set(seen).size).toBe(250)
  })

  it('weigert een cursor met een ongeldige vorm', async () => {
    const { repo, tenant } = await setup()
    await expect(repo.listAudit(tenant, { at: '2027-03-15', sortKey: 'A'.repeat(22) }, 10)).rejects.toBeInstanceOf(InvalidData)
    await expect(repo.listAudit(tenant, { at: '2027-03-15T00:00:00Z', sortKey: "' OR 1=1 --" }, 10)).rejects.toBeInstanceOf(InvalidData)
  })

  it('AU5: een regel zonder sort_key (geschreven door oudere code na een rollback) wordt getoond en aangevuld', async () => {
    const { repo, tenant, driver } = await setup()
    await repo.occupySeat(tenant, user(1), '2027-03-15', '2027-03-15T00:00:00Z')
    // Zo schrijft de code van vóór v2: zonder sort_key.
    driver.raw
      .prepare("INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id) VALUES (?, '2027-03-15T00:00:00Z', NULL, 'seat-bezet', NULL, ?)")
      .run(tenant, user(2))
    const entries = await repo.listAudit(tenant, null, 10)
    expect(entries.map((e) => e.subjectUserId).sort()).toEqual([user(1), user(2)])
    for (const e of entries) expect(e.sortKey).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(driver.raw.prepare('SELECT count(*) AS n FROM audit_log WHERE sort_key IS NULL').get()).toEqual({ n: 0 })
  })

  it('AU5: de opruiming vult ontbrekende sort_keys aan, over alle tenants heen', async () => {
    const { repo, tenant, driver } = await setup()
    const other = await repo.createTenant('bbbbbbbb-0000-4000-8000-00000000000b', 'personal', '2027-01-01')
    const insert = driver.raw.prepare("INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id) VALUES (?, '2027-03-15T10:00:00Z', NULL, 'seat-vrijgegeven', NULL, ?)")
    for (let i = 0; i < 3; i++) insert.run(tenant, user(i))
    insert.run(other, user(9))
    await repo.cleanup({ seatsBefore: '2026-12-15', auditBefore: '2026-02-15T10:00:00Z', rateLimitBefore: 0, at: '2027-03-15T10:00:00Z' })
    const rows = driver.raw.prepare('SELECT sort_key FROM audit_log').all() as { sort_key: string | null }[]
    expect(rows).toHaveLength(4)
    for (const r of rows) expect(r.sort_key).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('listAudit vult alleen de eigen tenant aan (tenantisolatie)', async () => {
    const { repo, tenant, driver } = await setup()
    const other = await repo.createTenant('bbbbbbbb-0000-4000-8000-00000000000b', 'personal', '2027-01-01')
    driver.raw
      .prepare("INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id) VALUES (?, '2027-03-15T10:00:00Z', NULL, 'seat-vrijgegeven', NULL, ?)")
      .run(other, user(9))
    expect(await repo.listAudit(tenant, null, 10)).toEqual([])
    expect(driver.raw.prepare('SELECT count(*) AS n FROM audit_log WHERE sort_key IS NULL').get()).toEqual({ n: 1 })
  })
})

describe('repository', () => {
  it('een tenant zonder GUID wordt nooit gevonden', async () => {
    const { repo } = await setup()
    expect(await repo.findTenant('entra', TID)).not.toBeNull()
    expect(await repo.findTenant('entra', TID.toUpperCase())).toBeNull()
    expect(await repo.findTenant('entra', "' OR 1=1 --")).toBeNull()
  })

  it('het huidige abonnement is dat met de laatste starts_on tot vandaag', async () => {
    const { repo, tenant } = await setup()
    await repo.addSubscription(tenant, { tier: 'tot-25', apps: ['gezinsplan'], features: [], startsOn: '2026-01-01', endsOn: '2026-12-31', status: 'actief' })
    await repo.addSubscription(tenant, { tier: 'tot-50', apps: ['gezinsplan'], features: [], startsOn: '2027-01-01', endsOn: '2027-12-31', status: 'actief' })
    await repo.addSubscription(tenant, { tier: 'tot-100', apps: ['gezinsplan'], features: [], startsOn: '2028-01-01', endsOn: '2028-12-31', status: 'actief' })
    expect((await repo.currentSubscription(tenant, '2027-03-15'))?.tier).toBe('tot-50')
    expect((await repo.currentSubscription(tenant, '2025-03-15'))).toBeNull()
  })

  it('een ongeldige rij in subscriptions wordt bij het lezen geweigerd', async () => {
    const { repo, tenant, driver } = await setup()
    driver.raw
      .prepare("INSERT INTO subscriptions (id, tenant_id, tier, apps, features, starts_on, ends_on, status) VALUES ('sub_x', ?, 'tot-25', '[\"<script>\"]', '[]', '2027-01-01', '2027-12-31', 'actief')")
      .run(tenant)
    await expect(repo.currentSubscription(tenant, '2027-03-15')).rejects.toBeInstanceOf(InvalidData)
  })

  it('een seat-ID is random en geen afgeleide van de oid', async () => {
    const { repo, tenant } = await setup()
    await repo.occupySeat(tenant, OID, '2027-03-15', AT)
    const [seat] = await repo.listSeats(tenant, null, 1)
    expect(seat.id).toMatch(/^s_[A-Za-z0-9_-]{22}$/)
    expect(seat.id).not.toContain(OID.slice(0, 8))
  })

  it('een mislukte transactie laat niets achter', async () => {
    const { repo, tenant, driver } = await setup()
    await expect(
      driver.transaction(async (tx) => {
        await tx.run("INSERT INTO seats (id, tenant_id, user_id, assigned_on, last_active_on) VALUES ('s_aaaaaaaaaaaaaaaaaaaaaa', ?, ?, '2027-03-15', '2027-03-15')", [tenant, OID])
        throw new Error('stop')
      }),
    ).rejects.toThrow('stop')
    expect(await repo.listSeats(tenant, null, 10)).toEqual([])
  })
})
