import { describe, expect, it } from 'vitest'
import { seatStatus } from './admin'
import { cutoffs, dayStamp } from './cleanup'
import { DAY_MS, OID_1, OID_2, OID_ADMIN, OID_B, T0, TID_A, TID_B, createTestEnv, responseValidator, type TestEnv } from './testkit'

// Spec licentie-API §10.5 (T1–T10) en §10.1 S13 (elk 200-antwoord valideert tegen openapi.yaml).

const validate = responseValidator()
const today = new Date(T0).toISOString().slice(0, 10)

async function call(env: TestEnv, method: string, path: string, token: string, template = path.replace(/s_[A-Za-z0-9_-]{22}/, '{id}').split('?')[0]) {
  const res = await env.request(method, path, { token })
  const body = JSON.parse(await res.text())
  if (res.status === 200) {
    // S13
    const result = validate(template, method, 200, body)
    expect(result.errors, `${method} ${path}`).toBeNull()
  }
  return { status: res.status, body }
}

const login = async (env: TestEnv, oid = OID_1, tid = TID_A) => env.request('POST', '/v1/token', { token: await env.token({ oid, tid }) })

function seats(env: TestEnv) {
  return env.driver.raw.prepare('SELECT * FROM seats ORDER BY id').all() as Record<string, unknown>[]
}
function audit(env: TestEnv) {
  return env.driver.raw.prepare('SELECT * FROM audit_log ORDER BY id').all() as Record<string, unknown>[]
}

describe('seats bij POST /v1/token', () => {
  it('T1: eerste aanmelding: seat met assigned_on = last_active_on = vandaag, auditregel seat-bezet', async () => {
    const env = await createTestEnv()
    expect((await login(env)).status).toBe(200)
    const [seat] = seats(env)
    expect(seat).toMatchObject({ tenant_id: env.tenantA, user_id: OID_1, assigned_on: today, last_active_on: today, released_on: null })
    expect(audit(env)).toEqual([
      { id: 1, tenant_id: env.tenantA, at: '2027-03-15T00:00:00Z', actor_user_id: null, action: 'seat-bezet', seat_id: seat.id, subject_user_id: OID_1 },
    ])
  })

  it('T2: tweede aanmelding dezelfde dag of later: last_active_on bijgewerkt, geen nieuwe auditregel', async () => {
    const env = await createTestEnv()
    await login(env)
    await login(env)
    env.clock.now += 3 * DAY_MS
    await login(env)
    expect(seats(env)).toHaveLength(1)
    expect(seats(env)[0].last_active_on).toBe('2027-03-18')
    expect(seats(env)[0].assigned_on).toBe(today)
    expect(audit(env)).toHaveLength(1)
  })

  it('T3: aanmelding na vrijgeven: released_on = NULL, auditregel seat-bezet', async () => {
    const env = await createTestEnv()
    await login(env)
    const id = seats(env)[0].id as string
    expect((await call(env, 'POST', `/v1/seats/${id}/release`, await env.adminToken())).status).toBe(200)
    env.clock.now += DAY_MS
    await login(env)
    expect(seats(env)[0]).toMatchObject({ id, released_on: null, last_active_on: '2027-03-16' })
    expect(audit(env).map((a) => a.action)).toEqual(['seat-bezet', 'seat-vrijgegeven', 'seat-bezet'])
    // seat-bezet alleen de dag (spec §5.2, #96); vrijgeven is een handeling van de beheerder, op de minuut.
    expect(audit(env).map((a) => a.at)).toEqual(['2027-03-15T00:00:00Z', '2027-03-15T10:00:00Z', '2027-03-16T00:00:00Z'])
  })

  it('dayStamp: middernacht UTC van een dag, en weigert alles wat al een tijdstip draagt', () => {
    expect(dayStamp('2027-03-15')).toBe('2027-03-15T00:00:00Z')
    for (const bad of ['2027-03-15T10:00:00Z', '15/03/2027', '']) expect(() => dayStamp(bad)).toThrow()
  })

  it('seat-bezet bewaart nooit het tijdstip van aanmelding, alleen de dag (spec §5.2, #96)', async () => {
    const env = await createTestEnv()
    // Aanmeldingen verspreid over de dag, ook vlak voor middernacht.
    const momenten = [T0 - 10 * 60 * 60 * 1000 + 1, T0 + 17_000, T0 + 3 * 60 * 60 * 1000 + 59_999, T0 + 14 * 60 * 60 * 1000 - 1]
    for (const [i, t] of momenten.entries()) {
      env.clock.now = t
      expect((await login(env, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)).status).toBe(200)
    }
    const rows = audit(env)
    expect(rows).toHaveLength(momenten.length)
    for (const row of rows) expect(row.at).toBe('2027-03-15T00:00:00Z')
    const r = await call(env, 'GET', '/v1/audit', await env.adminToken())
    const bezet = r.body.entries.filter((e: { action: string }) => e.action === 'seat-bezet')
    expect(bezet).toHaveLength(momenten.length)
    for (const e of bezet) expect(e.at).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00Z$/)
  })

  it('T9: meer seats dan de staffel: een nieuwe gebruiker krijgt toch een token (B-11)', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 30; i++) {
      const oid = `00000000-0000-4000-8000-${String(1000 + i).padStart(12, '0')}`
      expect((await login(env, oid)).status).toBe(200)
    }
    expect(seats(env)).toHaveLength(30)
  })
})

describe('seatStatus (T4)', () => {
  it('dag 30 na last_active_on: actief, dag 31: inactief', () => {
    expect(seatStatus({ lastActiveOn: '2027-02-13', releasedOn: null }, '2027-03-15')).toBe('actief')
    expect(seatStatus({ lastActiveOn: '2027-02-12', releasedOn: null }, '2027-03-15')).toBe('inactief')
    expect(seatStatus({ lastActiveOn: '2027-02-12', releasedOn: '2027-02-12' }, '2027-03-15')).toBe('vrijgegeven')
    expect(seatStatus({ lastActiveOn: '2027-03-15', releasedOn: '2027-03-01' }, '2027-03-15')).toBe('actief')
  })

  it('T4 via de API: de tellers in GET /v1/tenant volgen dezelfde regel', async () => {
    const env = await createTestEnv()
    await login(env, OID_1)
    env.clock.now += DAY_MS
    await login(env, OID_2)
    env.clock.now = T0 + 30 * DAY_MS
    let r = await call(env, 'GET', '/v1/tenant', await env.adminToken())
    expect(r.body.seats).toEqual({ active: 2, inactive: 0, released: 0 })
    env.clock.now = T0 + 31 * DAY_MS
    r = await call(env, 'GET', '/v1/tenant', await env.adminToken())
    expect(r.body.seats).toEqual({ active: 1, inactive: 1, released: 0 })
    const list = await call(env, 'GET', '/v1/seats', await env.adminToken())
    expect(list.body.seats.map((s: { userId: string; status: string }) => [s.userId, s.status]).sort()).toEqual(
      [
        [OID_1, 'inactief'],
        [OID_2, 'actief'],
      ].sort(),
    )
  })
})

describe('bewaartermijnen (T5, T6)', () => {
  it('T5: seat met last_active_on 90 dagen geleden blijft, 91 dagen wordt verwijderd met auditregel seat-verwijderd', async () => {
    const env = await createTestEnv({ endsOn: '2028-12-31' })
    await login(env, OID_1)
    env.clock.now = T0 + DAY_MS
    await login(env, OID_2)
    // 90 dagen na de laatste activiteit van OID_2, 91 na die van OID_1. Het eerste request van
    // het uur ruimt op.
    env.clock.now = T0 + 91 * DAY_MS + 2 * 60 * 60 * 1000
    expect((await call(env, 'GET', '/v1/tenant', await env.adminToken())).status).toBe(200)
    expect(seats(env).map((s) => s.user_id)).toEqual([OID_2])
    const removed = audit(env).filter((a) => a.action === 'seat-verwijderd')
    expect(removed).toHaveLength(1)
    expect(removed[0]).toMatchObject({ actor_user_id: null, subject_user_id: OID_1, tenant_id: env.tenantA })
  })

  it('T5: ook een vrijgegeven seat wordt na 90 dagen verwijderd', async () => {
    const env = await createTestEnv({ endsOn: '2028-12-31' })
    await login(env)
    const id = seats(env)[0].id as string
    await call(env, 'POST', `/v1/seats/${id}/release`, await env.adminToken())
    env.clock.now = T0 + 92 * DAY_MS
    await call(env, 'GET', '/v1/audit', await env.adminToken())
    expect(seats(env)).toEqual([])
  })

  it('T6: auditregel ouder dan 13 maanden wordt verwijderd, een jongere blijft', async () => {
    const env = await createTestEnv({ endsOn: '2029-12-31' })
    const insert = env.driver.raw.prepare("INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id) VALUES (?, ?, NULL, 'seat-bezet', NULL, ?)")
    insert.run(env.tenantA, '2026-02-15T09:59:00Z', OID_1) // 13 maanden en 1 minuut voor T0
    insert.run(env.tenantA, '2026-02-15T10:01:00Z', OID_2) // net jonger dan 13 maanden
    expect(cutoffs(T0).auditBefore).toBe('2026-02-15T10:00:00Z')
    await call(env, 'GET', '/v1/tenant', await env.adminToken())
    expect(audit(env).map((a) => a.subject_user_id)).toEqual([OID_2])
  })

  it('de opruiming draait hoogstens één keer per uur per isolate', async () => {
    const env = await createTestEnv({ endsOn: '2029-12-31' })
    await call(env, 'GET', '/v1/tenant', await env.adminToken())
    const insert = env.driver.raw.prepare("INSERT INTO audit_log (tenant_id, at, actor_user_id, action, seat_id, subject_user_id) VALUES (?, '2020-01-01T00:00:00Z', NULL, 'seat-bezet', NULL, NULL)")
    insert.run(env.tenantA)
    env.clock.now += 59 * 60 * 1000
    await call(env, 'GET', '/v1/tenant', await env.adminToken())
    expect(audit(env)).toHaveLength(1)
    env.clock.now += 2 * 60 * 1000
    await call(env, 'GET', '/v1/tenant', await env.adminToken())
    expect(audit(env)).toHaveLength(0)
  })

  it('rate-limittellers ouder dan een uur worden verwijderd', async () => {
    const env = await createTestEnv()
    await login(env)
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM rate_limits').get()).toEqual({ n: 1 })
    env.clock.now += 3 * 60 * 60 * 1000
    await call(env, 'GET', '/v1/tenant', await env.adminToken())
    const windows = env.driver.raw.prepare('SELECT window_start FROM rate_limits').all() as { window_start: number }[]
    expect(windows.every((w) => w.window_start >= Math.floor(env.clock.now / 1000) - 3600)).toBe(true)
  })
})

describe('beheer-endpoints en tenantisolatie', () => {
  it('GET /v1/tenant geeft de status van de eigen tenant (S13)', async () => {
    const env = await createTestEnv()
    await login(env)
    const r = await call(env, 'GET', '/v1/tenant', await env.adminToken())
    expect(r).toEqual({
      status: 200,
      body: {
        tenantId: TID_A,
        provider: 'entra',
        deviceMode: 'personal',
        subscription: {
          tier: 'tot-25',
          apps: ['gezinsplan'],
          features: ['m365-opslag'],
          startsOn: '2027-01-01',
          endsOn: '2027-12-31',
          status: 'actief',
          graceUntil: '2028-01-14',
        },
        seats: { active: 1, inactive: 0, released: 0 },
      },
    })
  })

  it('GET /v1/tenant werkt ook zonder of met een verlopen abonnement', async () => {
    const none = await createTestEnv({ endsOn: null })
    expect((await call(none, 'GET', '/v1/tenant', await none.adminToken())).body.subscription).toBeNull()
    const expired = await createTestEnv({ endsOn: '2027-01-31' })
    expect((await call(expired, 'GET', '/v1/tenant', await expired.adminToken())).body.subscription.status).toBe('verlopen')
  })

  it('T7: beheerder van tenant A ziet geen seats of audit van B, en kan geen seat van B vrijgeven', async () => {
    const env = await createTestEnv()
    await login(env, OID_1, TID_A)
    await login(env, OID_B, TID_B)
    const seatB = seats(env).find((s) => s.user_id === OID_B)!
    const before = { ...seatB }
    const adminA = await env.adminToken()

    const list = await call(env, 'GET', '/v1/seats', adminA)
    expect(list.body.seats.map((s: { userId: string }) => s.userId)).toEqual([OID_1])
    const log = await call(env, 'GET', '/v1/audit', adminA)
    expect(log.body.entries.map((e: { subjectUserId: string }) => e.subjectUserId)).toEqual([OID_1])

    const release = await call(env, 'POST', `/v1/seats/${seatB.id}/release`, adminA)
    expect(release).toEqual({ status: 404, body: { code: 'niet-gevonden' } })
    expect(seats(env).find((s) => s.id === seatB.id)).toEqual(before)

    // Een onbestaand ID geeft exact hetzelfde antwoord (geen enumeratie).
    expect(await call(env, 'POST', '/v1/seats/s_AAAAAAAAAAAAAAAAAAAAAA/release', adminA)).toEqual({ status: 404, body: { code: 'niet-gevonden' } })
    // Een cursor uit tenant B lekt niets: het is alleen een ondergrens binnen tenant A.
    const page = await call(env, 'GET', `/v1/seats?cursor=${seatB.id}`, adminA)
    expect(page.body.seats.every((s: { userId: string }) => s.userId === OID_1)).toBe(true)
  })

  it('T8: twee keer vrijgeven: 200, 200, één auditregel, actor = oid van de beheerder', async () => {
    const env = await createTestEnv()
    await login(env)
    const id = seats(env)[0].id as string
    const first = await call(env, 'POST', `/v1/seats/${id}/release`, await env.adminToken())
    const second = await call(env, 'POST', `/v1/seats/${id}/release`, await env.adminToken())
    expect(first.status).toBe(200)
    expect(second).toEqual(first)
    expect(first.body).toEqual({ id, userId: OID_1, assignedOn: today, lastActiveOn: today, status: 'vrijgegeven' })
    const releases = audit(env).filter((a) => a.action === 'seat-vrijgegeven')
    expect(releases).toHaveLength(1)
    expect(releases[0]).toMatchObject({ actor_user_id: OID_ADMIN, subject_user_id: OID_1, seat_id: id })
  })

  it('vrijgeven met body {}: 200', async () => {
    const env = await createTestEnv()
    await login(env)
    const id = seats(env)[0].id as string
    const res = await env.request('POST', `/v1/seats/${id}/release`, { token: await env.adminToken(), body: '{}' })
    expect(res.status).toBe(200)
  })

  it('T10: cursor over 250 seats met limit=100: drie pagina\'s, geen dubbels, geen ontbrekende', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 250; i++) {
      await env.repo.occupySeat(env.tenantA, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, today, '2027-03-15T10:00:00Z')
    }
    const admin = await env.adminToken()
    const pages: number[] = []
    const ids: string[] = []
    let cursor: string | null = null
    do {
      const r = await call(env, 'GET', `/v1/seats?limit=100${cursor ? `&cursor=${cursor}` : ''}`, admin)
      expect(r.status).toBe(200)
      pages.push(r.body.seats.length)
      ids.push(...r.body.seats.map((s: { id: string }) => s.id))
      cursor = r.body.nextCursor
    } while (cursor !== null)
    expect(pages).toEqual([100, 100, 50])
    expect(new Set(ids).size).toBe(250)
    expect(ids).toEqual([...ids].sort())
  })

  it('standaardlimiet seats is 100', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 105; i++) await env.repo.occupySeat(env.tenantA, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, today, '2027-03-15T10:00:00Z')
    const r = await call(env, 'GET', '/v1/seats', await env.adminToken())
    expect(r.body.seats).toHaveLength(100)
    expect(r.body.nextCursor).not.toBeNull()
  })

  it('audit: nieuwste eerst, paginering met cursor, at op de minuut (S13)', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 5; i++) {
      env.clock.now = T0 + i * 61_000 + 17_000
      await login(env, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    }
    const admin = await env.adminToken()
    const p1 = await call(env, 'GET', '/v1/audit?limit=3', admin)
    expect(p1.body.entries.map((e: { id: string }) => e.id)).toEqual(['a_000000000005', 'a_000000000004', 'a_000000000003'])
    expect(p1.body.entries.every((e: { at: string }) => /:00Z$/.test(e.at))).toBe(true)
    const p2 = await call(env, 'GET', `/v1/audit?limit=3&cursor=${p1.body.nextCursor}`, admin)
    expect(p2.body.entries.map((e: { id: string }) => e.id)).toEqual(['a_000000000002', 'a_000000000001'])
    expect(p2.body.nextCursor).toBeNull()
  })

  it.each(['/v1/seats?cursor=abc', '/v1/audit?cursor=abc', '/v1/audit?cursor=0'])('ongeldige cursor %s: 400', async (path) => {
    const env = await createTestEnv()
    expect(await call(env, 'GET', path, await env.adminToken())).toEqual({ status: 400, body: { code: 'ongeldig-verzoek' } })
  })

  it('een beheerder met beide rollen kan ook een token halen', async () => {
    const env = await createTestEnv()
    const res = await env.request('POST', '/v1/token', { token: await env.token({ roles: ['Binnenzak.Admin', 'Binnenzak.User'] }) })
    expect(res.status).toBe(200)
  })
})
