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
    expect(driver.raw.prepare('SELECT version FROM schema_migrations').all()).toEqual([{ version: 1 }])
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
