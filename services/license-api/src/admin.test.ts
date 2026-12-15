import { describe, expect, it } from 'vitest'
import { base64urlDecode } from '@binnenzak/license'
import { INACTIVE_AFTER_DAYS, seatStatus } from './admin'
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
      {
        id: 1,
        tenant_id: env.tenantA,
        at: '2027-03-15T00:00:00Z',
        actor_user_id: null,
        action: 'seat-bezet',
        seat_id: seat.id,
        subject_user_id: OID_1,
        sort_key: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      },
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

const oid = (i: number) => `00000000-0000-4000-8000-${String(10_000 + i).padStart(12, '0')}`
const tenantStatus = async (env: TestEnv) => (await call(env, 'GET', '/v1/tenant', await env.adminToken())).body

describe('staffel voor de beheerder (AC 3, BH1)', () => {
  it.each([
    [25, 'binnen'],
    [26, 'overschreden'],
    [31, 'overschreden'],
    [32, 'zwaar-overschreden'],
  ])('BH1: %i actieve gebruikers bij tot-25: tier, tierLimit, seats.active en tierStatus %s (S13)', async (n, status) => {
    const env = await createTestEnv()
    for (let i = 0; i < n; i++) await env.repo.occupySeat(env.tenantA, oid(i), today, `${today}T00:00:00Z`)
    const body = await tenantStatus(env)
    expect(body.subscription.tier).toBe('tot-25')
    expect(body.subscription.tierLimit).toBe(25)
    expect(body.seats.active).toBe(n)
    expect(body.tierStatus).toBe(status)
  })

  it('BH1: een onbekende staffel geeft tierLimit null en tierStatus onbekend', async () => {
    const env = await createTestEnv({ endsOn: null })
    await env.repo.addSubscription(env.tenantA, { tier: 'pilot', apps: ['gezinsplan'], features: [], startsOn: '2027-01-01', endsOn: '2027-12-31', status: 'actief' })
    const body = await tenantStatus(env)
    expect(body.subscription.tierLimit).toBeNull()
    expect(body.tierStatus).toBe('onbekend')
  })

  it('inactieve en vrijgegeven seats tellen niet mee voor de staffel', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 26; i++) await env.repo.occupySeat(env.tenantA, oid(i), '2027-02-01', '2027-02-01T00:00:00Z')
    expect((await tenantStatus(env)).tierStatus).toBe('binnen')
    expect((await tenantStatus(env)).seats).toEqual({ active: 0, inactive: 26, released: 0 })
  })
})

describe('seat-levensloop, gelijk aan de simulator (AC 1, B-28)', () => {
  it('SL1: de eerste aanmelding telt 1', async () => {
    const env = await createTestEnv()
    await login(env)
    expect((await tenantStatus(env)).seats.active).toBe(1)
  })

  it('SL2 en SL3: laatst actief 30 dagen geleden telt mee, 31 dagen geleden niet', async () => {
    const env = await createTestEnv()
    await login(env)
    env.clock.now = T0 + 30 * DAY_MS
    expect((await tenantStatus(env)).seats.active).toBe(1)
    env.clock.now = T0 + 31 * DAY_MS
    expect((await tenantStatus(env)).seats).toEqual({ active: 0, inactive: 1, released: 0 })
  })

  it('SL4 en SL5: vrijgeven telt meteen niet meer, opnieuw aanmelden telt weer', async () => {
    const env = await createTestEnv()
    await login(env)
    const id = seats(env)[0].id as string
    await call(env, 'POST', `/v1/seats/${id}/release`, await env.adminToken())
    expect((await tenantStatus(env)).seats).toEqual({ active: 0, inactive: 0, released: 1 })
    await login(env)
    expect((await tenantStatus(env)).seats).toEqual({ active: 1, inactive: 0, released: 0 })
  })

  it('SL6: de tijdlijn van Jens uit de simulator: laatst actief op dag 60, vrij op dag 91', async () => {
    const env = await createTestEnv({ endsOn: '2028-12-31' })
    const day = (n: number) => T0 + n * DAY_MS
    // Dag 2: eerste aanmelding; tot dag 60 om de paar dagen.
    for (let d = 2; d <= 60; d += 3) {
      env.clock.now = day(d)
      await login(env)
    }
    env.clock.now = day(60)
    await login(env)
    for (const [d, active] of [
      [61, 1],
      [90, 1],
      [91, 0],
    ] as const) {
      env.clock.now = day(d)
      expect((await tenantStatus(env)).seats.active, `dag ${d}`).toBe(active)
    }
  })

  it('B-28: de grens in de code is "laatst actief < vandaag − 30", dus vrij op dag INACTIVE_AFTER_DAYS + 1', () => {
    expect(INACTIVE_AFTER_DAYS).toBe(30)
    expect(seatStatus({ lastActiveOn: '2027-01-01', releasedOn: null }, '2027-01-31')).toBe('actief')
    expect(seatStatus({ lastActiveOn: '2027-01-01', releasedOn: null }, '2027-02-01')).toBe('inactief')
  })
})

describe('geen blokkade bij overschrijding (AC 2, B-11)', () => {
  const decode = (token: string) => {
    const [h, p] = token.split('.')
    const dec = (x: string) => JSON.parse(new TextDecoder().decode(base64urlDecode(x)))
    return { header: dec(h), payload: dec(p) }
  }

  it('NB1 en NB2: bij tot-25 met 40 actieve seats krijgen een 41e en een bestaande gebruiker een token', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 40; i++) await env.repo.occupySeat(env.tenantA, oid(i), today, `${today}T00:00:00Z`)
    expect((await tenantStatus(env)).tierStatus).toBe('zwaar-overschreden')
    const nieuw = await login(env, oid(40))
    expect(nieuw.status).toBe(200)
    const bestaand = await login(env, oid(3))
    expect(bestaand.status).toBe(200)
    expect((await tenantStatus(env)).seats.active).toBe(41)
  })

  it('NB3: de token heeft geen nieuwe claim of header, ook niet bij een zware overschrijding', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 40; i++) await env.repo.occupySeat(env.tenantA, oid(i), today, `${today}T00:00:00Z`)
    const res = await login(env, oid(40))
    const { header, payload } = decode(JSON.parse(await res.text()).token)
    expect(Object.keys(header)).toEqual(['alg', 'typ', 'kid'])
    expect(Object.keys(payload).sort()).toEqual(['apps', 'deviceMode', 'exp', 'features', 'graceUntil', 'iat', 'iss', 'sub', 'tid', 'tier'].sort())
    for (const v of Object.values(payload)) expect(String(v)).not.toMatch(/^(binnen|overschreden|zwaar-overschreden|onbekend)$/)
    expect(JSON.stringify(payload)).not.toMatch(/overschreden|tierStatus|tierLimit/)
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
          tierLimit: 25,
        },
        seats: { active: 1, inactive: 0, released: 0 },
        tierStatus: 'binnen',
      },
    })
  })

  it('GET /v1/tenant werkt ook zonder of met een verlopen abonnement', async () => {
    const none = await createTestEnv({ endsOn: null })
    // BH2: zonder abonnement geen staffelstatus.
    const r = await call(none, 'GET', '/v1/tenant', await none.adminToken())
    expect(r.body.subscription).toBeNull()
    expect(r.body.tierStatus).toBeNull()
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

  it('audit: nieuwste eerst over de dagen heen, paginering met cursor, at op de minuut (S13)', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 5; i++) {
      env.clock.now = T0 + i * DAY_MS + 17_000
      await login(env, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    }
    const admin = await env.adminToken()
    const p1 = await call(env, 'GET', '/v1/audit?limit=3', admin)
    expect(p1.body.entries.map((e: { at: string }) => e.at)).toEqual(['2027-03-19T00:00:00Z', '2027-03-18T00:00:00Z', '2027-03-17T00:00:00Z'])
    expect(p1.body.entries.every((e: { at: string }) => /:00Z$/.test(e.at))).toBe(true)
    expect(p1.body.nextCursor).toMatch(/^202703170000_[A-Za-z0-9_-]{22}$/)
    const p2 = await call(env, 'GET', `/v1/audit?limit=3&cursor=${p1.body.nextCursor}`, admin)
    expect(p2.body.entries.map((e: { at: string }) => e.at)).toEqual(['2027-03-16T00:00:00Z', '2027-03-15T00:00:00Z'])
    expect(p2.body.nextCursor).toBeNull()
  })

  it('AU1: een seat-bezet tussen twee vrijgaves op de minuut staat onderaan de dag, zonder ordinale waarde', async () => {
    const env = await createTestEnv()
    const users = [1, 2, 3].map((i) => `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`)
    // Dag ervoor: twee seats bezetten.
    env.clock.now = T0 - DAY_MS
    await login(env, users[0])
    await login(env, users[1])
    const ids = Object.fromEntries(seats(env).map((s) => [s.user_id as string, s.id as string]))
    // 09:14 vrijgave, ~10:00 een eerste aanmelding (alleen de dag), 11:02 vrijgave.
    env.clock.now = Date.UTC(2027, 2, 15, 9, 14, 30)
    expect((await call(env, 'POST', `/v1/seats/${ids[users[0]]}/release`, await env.adminToken())).status).toBe(200)
    env.clock.now = Date.UTC(2027, 2, 15, 10, 0, 0)
    await login(env, users[2])
    env.clock.now = Date.UTC(2027, 2, 15, 11, 2, 10)
    expect((await call(env, 'POST', `/v1/seats/${ids[users[1]]}/release`, await env.adminToken())).status).toBe(200)

    const r = await call(env, 'GET', '/v1/audit', await env.adminToken())
    const today = r.body.entries.filter((e: { at: string }) => e.at.startsWith('2027-03-15'))
    expect(today.map((e: { action: string; at: string }) => [e.action, e.at])).toEqual([
      ['seat-vrijgegeven', '2027-03-15T11:02:00Z'],
      ['seat-vrijgegeven', '2027-03-15T09:14:00Z'],
      ['seat-bezet', '2027-03-15T00:00:00Z'],
    ])
    // AU2: geen cijferreeks die oploopt met de insert, nergens in het antwoord.
    for (const e of r.body.entries) expect(e.id).toMatch(/^a_[A-Za-z0-9_-]{22}$/)
    expect(JSON.stringify(r.body)).not.toMatch(/a_0{6}/)
    const rows = audit(env)
    for (const row of rows) expect(JSON.stringify(r.body)).not.toContain(`"${row.id}"`)
  })

  it('AU2: het ID is de random sorteersleutel en volgt de insertvolgorde niet', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 30; i++) await env.repo.occupySeat(env.tenantA, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, today, `${today}T00:00:00Z`)
    const r = await call(env, 'GET', '/v1/audit?limit=100', await env.adminToken())
    const byInsert = audit(env).map((a) => `a_${a.sort_key}`)
    const shown = r.body.entries.map((e: { id: string }) => e.id)
    expect([...shown].sort()).toEqual([...byInsert].sort())
    expect(shown).not.toEqual(byInsert)
    expect(shown).not.toEqual([...byInsert].reverse())
  })

  it('AU3: cursor over 250 auditregels met dezelfde at via de API: geen dubbels, geen ontbrekende', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < 250; i++) await env.repo.occupySeat(env.tenantA, `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, today, `${today}T00:00:00Z`)
    const admin = await env.adminToken()
    const ids: string[] = []
    const pages: number[] = []
    let cursor: string | null = null
    do {
      const r = await call(env, 'GET', `/v1/audit?limit=100${cursor ? `&cursor=${cursor}` : ''}`, admin)
      pages.push(r.body.entries.length)
      ids.push(...r.body.entries.map((e: { id: string }) => e.id))
      cursor = r.body.nextCursor
    } while (cursor !== null)
    expect(pages).toEqual([100, 100, 50])
    expect(new Set(ids).size).toBe(250)
  })

  it.each([
    '/v1/seats?cursor=abc',
    '/v1/audit?cursor=abc',
    '/v1/audit?cursor=0',
    // AU4: een oude numerieke cursor.
    '/v1/audit?cursor=42',
    '/v1/audit?cursor=000000000042',
    // Een tijdstip dat niet bestaat, of een sleutel met de verkeerde lengte.
    '/v1/audit?cursor=202702300000_AAAAAAAAAAAAAAAAAAAAAA',
    '/v1/audit?cursor=202703152500_AAAAAAAAAAAAAAAAAAAAAA',
    '/v1/audit?cursor=202703151000_AAAAAAAAAAAAAAAAAAAAA',
    '/v1/audit?cursor=s_AAAAAAAAAAAAAAAAAAAAAA',
  ])('ongeldige cursor %s: 400', async (path) => {
    const env = await createTestEnv()
    expect(await call(env, 'GET', path, await env.adminToken())).toEqual({ status: 400, body: { code: 'ongeldig-verzoek' } })
  })

  it('een beheerder met beide rollen kan ook een token halen', async () => {
    const env = await createTestEnv()
    const res = await env.request('POST', '/v1/token', { token: await env.token({ roles: ['Binnenzak.Admin', 'Binnenzak.User'] }) })
    expect(res.status).toBe(200)
  })
})
