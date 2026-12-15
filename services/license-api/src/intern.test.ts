import { describe, expect, it } from 'vitest'
import { base64urlEncode } from '@binnenzak/license'
import { seatStatus } from './admin'
import { addDays } from './token'
import { APP_ORIGIN, OID_1, OID_2, OID_B, T0, TID_A, TID_B, createTestEnv, responseValidator, type TestEnv } from './testkit'

// Bouwplan #20 §7, IN1–IN9 en SL7: GET /v1/intern/staffels (ADR-0013 punt 2, B-27).
// Het contract voor de meldingsdienst (#101): exact deze sleutels, nooit oid's, Entra-tid's,
// seat-ID's of auditregels.

const PATH = '/v1/intern/staffels'
const SERVICE_KEY = base64urlEncode(new Uint8Array(32).fill(9))
const OTHER_KEY = base64urlEncode(new Uint8Array(32).fill(8))
const PEPPER = base64urlEncode(new Uint8Array(32).fill(7))
const validate = responseValidator()
const today = new Date(T0).toISOString().slice(0, 10)
const oid = (i: number) => `00000000-0000-4000-8000-${String(20_000 + i).padStart(12, '0')}`

const withKey = (opts: Parameters<typeof createTestEnv>[0] = {}) => createTestEnv({ ...opts, env: { MELDINGEN_DIENSTSLEUTEL: SERVICE_KEY, ...opts.env } })

let ipCounter = 0
async function get(env: TestEnv, path = PATH, key: string | null = SERVICE_KEY, headers: Record<string, string> = {}) {
  // Elk request een ander IP: laag 1 (30 per minuut per IP) mag deze tests niet beïnvloeden.
  ipCounter++
  const res = await env.request('GET', path, { ...(key === null ? {} : { token: key }), headers, ip: `198.51.${Math.floor(ipCounter / 250) % 250}.${ipCounter % 250}` })
  const text = await res.text()
  const body = text === '' ? null : JSON.parse(text)
  if (res.status === 200) {
    const result = validate(PATH, 'GET', 200, body)
    expect(result.errors).toBeNull()
  }
  return { status: res.status, body, headers: res.headers, text }
}

describe('GET /v1/intern/staffels: contract (IN1)', () => {
  it('IN1: met de juiste sleutel 200, en elk object heeft exact tenantRef, tier, tierLimit, active, tierStatus', async () => {
    const env = await withKey()
    for (let i = 0; i < 27; i++) await env.repo.occupySeat(env.tenantA, oid(i), today, `${today}T00:00:00Z`)
    await env.repo.occupySeat(env.tenantB, OID_B, today, `${today}T00:00:00Z`)
    const r = await get(env)
    expect(r.status).toBe(200)
    expect(Object.keys(r.body).sort()).toEqual(['date', 'nextCursor', 'tenants'])
    expect(r.body.date).toBe(today)
    expect(r.body.nextCursor).toBeNull()
    for (const t of r.body.tenants) expect(Object.keys(t).sort()).toEqual(['active', 'tenantRef', 'tier', 'tierLimit', 'tierStatus'])
    const byRef = Object.fromEntries(r.body.tenants.map((t: { tenantRef: string }) => [t.tenantRef, t]))
    expect(byRef[env.tenantA]).toEqual({ tenantRef: env.tenantA, tier: 'tot-25', tierLimit: 25, active: 27, tierStatus: 'overschreden' })
    expect(byRef[env.tenantB]).toEqual({ tenantRef: env.tenantB, tier: 'tot-25', tierLimit: 25, active: 1, tierStatus: 'binnen' })
    expect(r.headers.get('Cache-Control')).toBe('no-store')
  })

  it('een staffel buiten de tabel: tierLimit null en tierStatus onbekend', async () => {
    const env = await withKey({ endsOn: null })
    await env.repo.addSubscription(env.tenantA, { tier: 'pilot', apps: ['gezinsplan'], features: [], startsOn: '2027-01-01', endsOn: '2027-12-31', status: 'actief' })
    const r = await get(env)
    expect(r.body.tenants.find((t: { tenantRef: string }) => t.tenantRef === env.tenantA)).toEqual({
      tenantRef: env.tenantA,
      tier: 'pilot',
      tierLimit: null,
      active: 0,
      tierStatus: 'onbekend',
    })
  })

  it('paginering: limit en cursor, geen dubbels, geen ontbrekende, gesorteerd op de random tenantRef', async () => {
    const env = await withKey()
    for (let i = 0; i < 7; i++) {
      const t = await env.repo.createTenant(`dddddddd-0000-4000-8000-${String(i).padStart(12, '0')}`, 'personal', '2027-01-01')
      await env.repo.addSubscription(t, { tier: 'tot-100', apps: ['gezinsplan'], features: [], startsOn: '2027-01-01', endsOn: '2027-12-31', status: 'actief' })
    }
    const refs: string[] = []
    const pages: number[] = []
    let cursor: string | null = null
    do {
      const r = await get(env, `${PATH}?limit=4${cursor ? `&cursor=${cursor}` : ''}`)
      expect(r.status).toBe(200)
      pages.push(r.body.tenants.length)
      refs.push(...r.body.tenants.map((t: { tenantRef: string }) => t.tenantRef))
      cursor = r.body.nextCursor
    } while (cursor !== null)
    expect(pages).toEqual([4, 4, 1])
    expect(new Set(refs).size).toBe(9)
    expect(refs).toEqual([...refs].sort())
  })

  it('standaardlimiet is 100', async () => {
    const env = await withKey()
    for (let i = 0; i < 101; i++) {
      const t = await env.repo.createTenant(`eeeeeeee-0000-4000-8000-${String(i).padStart(12, '0')}`, 'personal', '2027-01-01')
      await env.repo.addSubscription(t, { tier: 'tot-25', apps: ['gezinsplan'], features: [], startsOn: '2027-01-01', endsOn: '2027-12-31', status: 'actief' })
    }
    const r = await get(env)
    expect(r.body.tenants).toHaveLength(100)
    expect(r.body.nextCursor).toMatch(/^t_[A-Za-z0-9_-]{22}$/)
  })
})

describe('authenticatie met de dienstsleutel (IN2, IN3)', () => {
  it('IN2: geen sleutel, een verkeerde sleutel, een Entra-token of een kapotte header: 401, zonder iets te lezen', async () => {
    const env = await withKey()
    const entra = await env.adminToken()
    const cases: (string | null)[] = [null, OTHER_KEY, entra, PEPPER, SERVICE_KEY.slice(0, 42), SERVICE_KEY + 'A', ` ${SERVICE_KEY}`, SERVICE_KEY.replace(/.$/, '!')]
    for (const key of cases) {
      const r = await get(env, PATH, key)
      expect(r.status, String(key).slice(0, 8)).toBe(401)
      expect(r.body).toEqual({ code: 'ongeldig-sso-token' })
      expect(r.headers.get('WWW-Authenticate')).toBe('Bearer')
    }
    for (const auth of [`bearer ${SERVICE_KEY}`, `Basic ${SERVICE_KEY}`, SERVICE_KEY, `Bearer  ${SERVICE_KEY}`]) {
      const res = await env.request('GET', PATH, { headers: { Authorization: auth } })
      expect(res.status).toBe(401)
    }
    // Een Entra-token raakt de JWKS van Microsoft niet aan op dit endpoint.
    expect(env.ms.state.calls).toBe(0)
    expect(env.driver.raw.prepare("SELECT count(*) AS n FROM rate_limits WHERE bucket LIKE 'intern:%'").get()).toEqual({ n: 0 })
  })

  it('IN2: de dienstsleutel op een Entra-endpoint geeft 401', async () => {
    const env = await withKey()
    for (const [m, p] of [
      ['POST', '/v1/token'],
      ['GET', '/v1/tenant'],
      ['GET', '/v1/seats'],
      ['GET', '/v1/audit'],
    ]) {
      const res = await env.request(m, p, { token: SERVICE_KEY })
      expect(res.status, p).toBe(401)
      expect(JSON.parse(await res.text())).toEqual({ code: 'ongeldig-sso-token' })
    }
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM seats').get()).toEqual({ n: 0 })
  })

  it('IN3: secret niet gezet: 503 voor dit endpoint, de rest van de API blijft werken', async () => {
    const env = await createTestEnv()
    expect((await get(env)).status).toBe(503)
    expect((await get(env)).body).toEqual({ code: 'tijdelijk-niet-beschikbaar' })
    expect((await env.request('POST', '/v1/token', { token: await env.token() })).status).toBe(200)
    expect((await env.request('GET', '/v1/tenant', { token: await env.adminToken() })).status).toBe(200)
    // Niet gezet is de normale toestand tot #101 live gaat: geen configuratielog.
    expect(env.logs.some((l) => 'cfg' in JSON.parse(l))).toBe(false)
  })

  it.each([
    ['te kort', 'kort'],
    ['geen 32 bytes', base64urlEncode(new Uint8Array(31).fill(9))],
    ['geen base64url', '+'.repeat(43)],
    ['gelijk aan LOG_PEPPER', PEPPER],
  ])('IN3: secret ongeldig (%s): 503 voor dit endpoint, de rest werkt, de log noemt alleen de naam', async (_naam, value) => {
    const env = await createTestEnv({ env: { MELDINGEN_DIENSTSLEUTEL: value } })
    expect((await get(env, PATH, value)).status).toBe(503)
    expect((await env.request('POST', '/v1/token', { token: await env.token() })).status).toBe(200)
    const cfg = env.logs.filter((l) => 'cfg' in JSON.parse(l))
    expect(cfg).toHaveLength(1)
    expect(cfg[0]).toMatch(/^\{"t":\d+,"cfg":"MELDINGEN_DIENSTSLEUTEL"\}$/)
    expect(env.logs.join('\n')).not.toContain(value)
  })
})

describe('transport (IN4, IN7)', () => {
  it.each([APP_ORIGIN, 'https://evil.example', 'null'])('IN4: met Origin %s: 403, zonder CORS-headers en zonder de sleutel te bekijken', async (origin) => {
    const env = await withKey()
    const r = await get(env, PATH, SERVICE_KEY, { Origin: origin })
    expect(r.status).toBe(403)
    expect(r.body).toEqual({ code: 'origin-niet-toegelaten' })
    for (const h of ['Access-Control-Allow-Origin', 'Access-Control-Allow-Methods', 'Access-Control-Allow-Headers', 'Vary']) expect(r.headers.get(h)).toBeNull()
  })

  it('IN4: een preflight, ook van de app-origin: 403, zonder CORS-headers', async () => {
    const env = await withKey()
    const res = await env.request('OPTIONS', PATH, {
      headers: { Origin: APP_ORIGIN, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    })
    expect(res.status).toBe(403)
    expect(JSON.parse(await res.text())).toEqual({ code: 'origin-niet-toegelaten' })
    for (const h of ['Access-Control-Allow-Origin', 'Access-Control-Allow-Methods', 'Access-Control-Allow-Headers']) expect(res.headers.get(h)).toBeNull()
  })

  it('POST op het interne endpoint: 405', async () => {
    const env = await withKey()
    const res = await env.request('POST', PATH, { token: SERVICE_KEY })
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('GET, OPTIONS')
  })

  it.each([
    `${PATH}?x=1`,
    `${PATH}?cursor=abc`,
    `${PATH}?cursor=s_AAAAAAAAAAAAAAAAAAAAAA`,
    `${PATH}?cursor=202703151000_AAAAAAAAAAAAAAAAAAAAAA`,
    `${PATH}?limit=0`,
    `${PATH}?limit=501`,
    `${PATH}?limit=1&limit=2`,
    `${PATH}?tenant=t_AAAAAAAAAAAAAAAAAAAAAA`,
  ])('IN7: %s: 400', async (path) => {
    const env = await withKey()
    const r = await get(env, path)
    expect(r.status).toBe(400)
    expect(r.body).toEqual({ code: 'ongeldig-verzoek' })
  })

  it('een geldige cursor die geen tenant is: lege pagina, geen fout', async () => {
    const env = await withKey()
    const r = await get(env, `${PATH}?cursor=t_zzzzzzzzzzzzzzzzzzzzzz`)
    expect(r.status).toBe(200)
    expect(r.body.tenants).toEqual([])
  })
})

describe('privacy en isolatie (IN5, IN8, IN9)', () => {
  it('IN5: antwoord en logregels bevatten geen oid, geen Entra-tid, geen seat-ID en geen sleutel', async () => {
    const env = await withKey()
    await env.request('POST', '/v1/token', { token: await env.token({ oid: OID_1 }) })
    await env.request('POST', '/v1/token', { token: await env.token({ oid: OID_2 }) })
    await env.request('POST', '/v1/token', { token: await env.token({ oid: OID_B, tid: TID_B }) })
    const before = env.logs.length
    const r = await get(env)
    await get(env, PATH, OTHER_KEY)
    await get(env, `${PATH}?x=1`)
    expect(r.status).toBe(200)
    const seatIds = (env.driver.raw.prepare('SELECT id FROM seats').all() as { id: string }[]).map((s) => s.id)
    expect(seatIds.length).toBe(3)
    const logs = env.logs.slice(before)
    const all = [r.text, ...logs].join('\n')
    for (const forbidden of [OID_1, OID_2, OID_B, TID_A, TID_B, SERVICE_KEY, OTHER_KEY, ...seatIds]) expect(all).not.toContain(forbidden)
    expect(r.text).not.toMatch(/s_[A-Za-z0-9_-]{22}|a_[A-Za-z0-9_-]{22}|[0-9a-f]{8}-[0-9a-f]{4}-/)
    expect(all).not.toContain('@')
    expect(logs).toHaveLength(3)
    for (const line of logs) {
      const entry = JSON.parse(line)
      // Geen `tr`: het antwoord gaat over meerdere tenants.
      expect(Object.keys(entry).sort()).toEqual(['m', 'ms', 'r', 's', 't'])
      expect(entry.r).toBe(PATH)
    }
    // Ook de interne tenant-ID's staan niet in de log (alleen in het antwoord, als tenantRef).
    expect(logs.join('\n')).not.toContain(env.tenantA)
  })

  it('IN6: laag 2: hoogstens 60 per uur; de 61e geeft 429 met Retry-After, het volgende uur weer 200', async () => {
    const env = await withKey()
    for (let i = 0; i < 60; i++) expect((await get(env)).status).toBe(200)
    const r = await get(env)
    expect(r.status).toBe(429)
    expect(r.body).toEqual({ code: 'te-veel-verzoeken' })
    expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0)
    env.clock.now += 60 * 60 * 1000
    expect((await get(env)).status).toBe(200)
    const buckets = env.driver.raw.prepare("SELECT bucket FROM rate_limits WHERE bucket LIKE 'intern:%'").all() as { bucket: string }[]
    expect(buckets.length).toBeGreaterThan(0)
    for (const { bucket } of buckets) {
      expect(bucket).toMatch(/^intern:[A-Za-z0-9_-]{22}$/)
      expect(bucket).not.toContain(SERVICE_KEY.slice(0, 12))
    }
  })

  it('IN8: elke tenant telt alleen de eigen seats', async () => {
    const env = await withKey()
    for (let i = 0; i < 3; i++) await env.repo.occupySeat(env.tenantA, oid(i), today, `${today}T00:00:00Z`)
    // Dezelfde oid's in tenant B (een gast in twee tenants), plus twee extra.
    for (let i = 0; i < 5; i++) await env.repo.occupySeat(env.tenantB, oid(i), today, `${today}T00:00:00Z`)
    const r = await get(env)
    const active = Object.fromEntries(r.body.tenants.map((t: { tenantRef: string; active: number }) => [t.tenantRef, t.active]))
    expect(active).toEqual({ [env.tenantA]: 3, [env.tenantB]: 5 })
  })

  it('IN9: zonder huidig abonnement (geen, alleen in de toekomst, of verlopen na de gratie) niet in de lijst; in gratie wel', async () => {
    const env = await withKey()
    const make = async (n: number, sub: { startsOn: string; endsOn: string; status?: 'actief' | 'opgezegd' } | null) => {
      const t = await env.repo.createTenant(`ffffffff-0000-4000-8000-${String(n).padStart(12, '0')}`, 'personal', '2026-01-01')
      if (sub) await env.repo.addSubscription(t, { tier: 'tot-25', apps: ['gezinsplan'], features: [], status: 'actief', ...sub })
      return t
    }
    const geen = await make(1, null)
    const toekomst = await make(2, { startsOn: addDays(today, 1), endsOn: '2028-12-31' })
    const verlopen = await make(3, { startsOn: '2026-01-01', endsOn: addDays(today, -15) })
    const gratie = await make(4, { startsOn: '2026-01-01', endsOn: addDays(today, -14) })
    const opgezegdVoorbij = await make(5, { startsOn: '2026-01-01', endsOn: addDays(today, -1), status: 'opgezegd' })
    const opgezegdLopend = await make(6, { startsOn: '2026-01-01', endsOn: today, status: 'opgezegd' })
    const refs = (await get(env)).body.tenants.map((t: { tenantRef: string }) => t.tenantRef)
    for (const t of [geen, toekomst, verlopen, opgezegdVoorbij]) expect(refs).not.toContain(t)
    for (const t of [gratie, opgezegdLopend, env.tenantA, env.tenantB]) expect(refs).toContain(t)
  })

  it('IN9: een verlopen tenant op de grens van een pagina breekt de paginering niet', async () => {
    const env = await withKey()
    for (let i = 0; i < 6; i++) {
      const t = await env.repo.createTenant(`abababab-0000-4000-8000-${String(i).padStart(12, '0')}`, 'personal', '2026-01-01')
      await env.repo.addSubscription(t, { tier: 'tot-25', apps: ['gezinsplan'], features: [], startsOn: '2026-01-01', endsOn: i % 2 === 0 ? '2026-06-30' : '2027-12-31', status: 'actief' })
    }
    const refs: string[] = []
    let cursor: string | null = null
    do {
      const r = await get(env, `${PATH}?limit=2${cursor ? `&cursor=${cursor}` : ''}`)
      refs.push(...r.body.tenants.map((t: { tenantRef: string }) => t.tenantRef))
      cursor = r.body.nextCursor
    } while (cursor !== null)
    // A, B en de drie met een lopend abonnement.
    expect(new Set(refs).size).toBe(5)
    expect(refs).toHaveLength(5)
  })
})

describe('SL7: één definitie van "actief"', () => {
  // Een kleine deterministische PRNG: willekeurige seat-sets, maar reproduceerbaar bij een fout.
  function prng(seed: number) {
    let s = seed >>> 0
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 2 ** 32
    }
  }

  it.each([1, 2, 3, 4, 5])('seed %i: countSeats().active = aantal seatStatus actief = active in het aggregaat = seats.active', async (seed) => {
    const env = await withKey({ endsOn: '2028-12-31' })
    const rnd = prng(seed)
    const n = 20 + Math.floor(rnd() * 40)
    for (let i = 0; i < n; i++) {
      const last = addDays(today, -Math.floor(rnd() * 45))
      const released = rnd() < 0.25 ? addDays(last, Math.floor(rnd() * 5) - 2) : null
      env.driver.raw
        .prepare('INSERT INTO seats (id, tenant_id, user_id, assigned_on, last_active_on, released_on) VALUES (?, ?, ?, ?, ?, ?)')
        .run(`s_${String(i).padStart(22, 'A')}`, env.tenantA, oid(i), '2027-01-01', last, released)
    }
    const rows = await env.repo.listSeats(env.tenantA, null, 500)
    const expected = rows.filter((s) => seatStatus(s, today) === 'actief').length
    const counts = await env.repo.countSeats(env.tenantA, addDays(today, -30))
    expect(counts.active).toBe(expected)
    expect(counts.active + counts.inactive + counts.released).toBe(n)
    const agg = (await get(env)).body.tenants.find((t: { tenantRef: string }) => t.tenantRef === env.tenantA)
    expect(agg.active).toBe(expected)
    const tenant = await env.request('GET', '/v1/tenant', { token: await env.adminToken() })
    expect(JSON.parse(await tenant.text()).seats.active).toBe(expected)
  })

  it('de dag wisselt op middernacht UTC (bouwplan §8, UTC-dag)', async () => {
    const env = await withKey()
    await env.repo.occupySeat(env.tenantA, oid(1), '2027-02-13', '2027-02-13T00:00:00Z')
    env.clock.now = Date.UTC(2027, 2, 15, 23, 59, 59)
    expect((await get(env)).body.tenants.find((t: { tenantRef: string }) => t.tenantRef === env.tenantA).active).toBe(1)
    env.clock.now = Date.UTC(2027, 2, 16, 0, 0, 0)
    const r = await get(env)
    expect(r.body.date).toBe('2027-03-16')
    expect(r.body.tenants.find((t: { tenantRef: string }) => t.tenantRef === env.tenantA).active).toBe(0)
  })
})
