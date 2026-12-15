import { describe, expect, it } from 'vitest'
import { OID_1, OID_2, OID_ADMIN, PII, T0, TID_A, createTestEnv, DAY_MS } from './testkit'
import { formatRequestLog } from './log'

// Spec licentie-API §10.3 (P1, P3) en §10.6 (R4): het acceptatiecriterium "Er staan geen namen
// of e-mailadressen in de database". Een volledige stroom met Entra-tokens vol herkenbare
// persoonsgegevens, daarna elke cel van elke tabel en elke logregel doorzoeken.

const CLIENT_IP = '198.51.100.10'

// Een geldige dienstsleutel (32 bytes), zodat ook het interne endpoint in de stroom zit (#20, IN5).
const SERVICE_KEY = 'S'.repeat(42) + 'A'

async function fullFlow() {
  const env = await createTestEnv({ endsOn: '2028-12-31', env: { MELDINGEN_DIENSTSLEUTEL: SERVICE_KEY } })
  // Tokens met naam, UPN, e-mail, IP ... (entraClaims voegt PII standaard toe).
  const user1 = await env.token({ oid: OID_1 })
  const user2 = await env.token({ oid: OID_2 })
  const admin = await env.adminToken()
  const tokens = [user1, user2, admin, SERVICE_KEY]
  const responses: string[] = []
  const push = async (r: Response) => responses.push(await r.text())

  await push(await env.request('POST', '/v1/token', { token: user1, ip: CLIENT_IP }))
  await push(await env.request('POST', '/v1/token', { token: user2, body: '{}', ip: CLIENT_IP }))
  await push(await env.request('GET', '/v1/tenant', { token: admin, ip: CLIENT_IP }))
  const list = await env.request('GET', '/v1/seats', { token: admin, ip: CLIENT_IP })
  const seats = JSON.parse(await list.clone().text()).seats as { id: string }[]
  await push(list)
  await push(await env.request('POST', `/v1/seats/${seats[0].id}/release`, { token: admin, ip: CLIENT_IP }))
  await push(await env.request('GET', '/v1/audit', { token: admin, ip: CLIENT_IP }))
  const intern = await env.request('GET', '/v1/intern/staffels', { token: SERVICE_KEY, ip: CLIENT_IP })
  if (intern.status !== 200) throw new Error('intern endpoint')
  await push(intern)
  await push(await env.request('GET', '/v1/intern/staffels', { token: user1, ip: CLIENT_IP }))
  // Foutpaden schrijven ook niets weg.
  await push(await env.request('POST', '/v1/token', { token: user1, body: JSON.stringify({ email: PII.email }), ip: CLIENT_IP }))
  await push(await env.request('POST', '/v1/token', { token: await env.token({ tid: 'cccccccc-0000-4000-8000-00000000000c' }), ip: CLIENT_IP }))
  // Opruimen na 100 dagen.
  env.clock.now = T0 + 100 * DAY_MS
  await push(await env.request('GET', '/v1/tenant', { token: await env.adminToken(), ip: CLIENT_IP }))
  return { env, tokens, seats, responses }
}

describe('geen namen of e-mailadressen (P1)', () => {
  it('geen enkele claimwaarde, geen @ en geen IP in eender welke cel van eender welke tabel', async () => {
    const { env } = await fullFlow()
    const cells = env.allCells()
    expect(cells.length).toBeGreaterThan(20)
    for (const cell of cells) {
      expect(cell).not.toContain('@')
      expect(cell).not.toContain(CLIENT_IP)
      for (const value of Object.values(PII)) expect(cell).not.toContain(value)
      // Ook geen delen van een naam (bv. alleen de familienaam).
      expect(cell.toLowerCase()).not.toMatch(/peeters|jana|voorziening/)
    }
  })

  it('de enige gebruikers-ID\'s in de database zijn oids (GUID)', async () => {
    const { env } = await fullFlow()
    const ids = env.driver.raw.prepare('SELECT user_id AS v FROM seats UNION SELECT actor_user_id FROM audit_log UNION SELECT subject_user_id FROM audit_log').all() as {
      v: string | null
    }[]
    for (const { v } of ids) if (v !== null) expect([OID_1, OID_2, OID_ADMIN]).toContain(v)
  })

  it('geen tijdstip van aanmelding: seat-bezet in audit_log alleen op de dag (spec §5.2, #96)', async () => {
    const { env } = await fullFlow()
    const rows = env.driver.raw.prepare('SELECT action, at FROM audit_log').all() as { action: string; at: string }[]
    const bezet = rows.filter((r) => r.action === 'seat-bezet')
    expect(bezet.length).toBeGreaterThan(0)
    // T0 is 10:00 UTC: het uur van de aanmelding mag nergens staan.
    for (const r of bezet) expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00Z$/)
    // De seats-tabel heeft alleen datums, geen tijdstippen.
    const seats = env.driver.raw.prepare('SELECT assigned_on, last_active_on, released_on FROM seats').all() as Record<string, string | null>[]
    for (const s of seats) for (const v of Object.values(s)) if (v !== null) expect(v).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('de API-antwoorden bevatten geen naam of e-mailadres', async () => {
    const { responses } = await fullFlow()
    const text = responses.join('\n')
    expect(text).not.toContain('@')
    for (const value of Object.values(PII)) expect(text).not.toContain(value)
  })
})

describe('logging (P3, R4)', () => {
  it('alleen de sleutels t, m, r, s, ms, tr; geen token, oid, Entra-tid, seat-ID, claim of IP', async () => {
    const { env, tokens, seats } = await fullFlow()
    expect(env.logs.length).toBeGreaterThanOrEqual(9)
    const all = env.logs.join('\n')
    for (const line of env.logs) {
      const entry = JSON.parse(line)
      for (const key of Object.keys(entry)) expect(['t', 'm', 'r', 's', 'ms', 'tr']).toContain(key)
      if (entry.tr !== undefined) expect(entry.tr).toMatch(/^[0-9a-f]{12}$/)
    }
    for (const token of tokens) for (const part of token.split('.')) expect(all).not.toContain(part.slice(0, 16))
    expect(env.logs.some((l) => JSON.parse(l).r === '/v1/intern/staffels')).toBe(true)
    for (const forbidden of [OID_1, OID_2, OID_ADMIN, TID_A, CLIENT_IP, env.tenantA, ...seats.map((s) => s.id), ...Object.values(PII)]) {
      expect(all).not.toContain(forbidden)
    }
    expect(all).not.toContain('@')
    // Het routesjabloon, nooit het echte pad.
    expect(env.logs.some((l) => JSON.parse(l).r === '/v1/seats/{id}/release')).toBe(true)
  })

  it('de tenantreferentie is stabiel per tenant en verschilt tussen tenants', async () => {
    const env = await createTestEnv()
    await env.request('POST', '/v1/token', { token: await env.token() })
    await env.request('GET', '/v1/tenant', { token: await env.adminToken() })
    await env.request('POST', '/v1/token', { token: await env.token({ tid: 'bbbbbbbb-0000-4000-8000-00000000000b', oid: OID_2 }) })
    const refs = env.logs.map((l) => JSON.parse(l).tr)
    expect(refs[0]).toBe(refs[1])
    expect(refs[2]).not.toBe(refs[0])
  })

  it('formatRequestLog laat geen onbekende sleutels of waarden door', () => {
    const line = JSON.parse(
      formatRequestLog({
        t: 1,
        m: 'POST\nX-Injected: 1',
        r: '/v1/seats/s_AAAAAAAAAAAAAAAAAAAAAA/release',
        s: 200,
        ms: 3,
        tr: 'jana@x.test',
        e: 'Error: jana@x.test',
        // @ts-expect-error extra sleutel
        token: 'abc',
      }),
    )
    expect(line).toEqual({ t: 1, m: '?', r: '?', s: 200, ms: 3 })
  })

  it('een onverwachte fout logt alleen het type, nooit de boodschap', async () => {
    const env = await createTestEnv()
    const boom = Object.assign(env.repo, {
      countSeats: async () => {
        throw new TypeError('kapot bij jana.peeters@voorbeeld-voorziening.test')
      },
    })
    void boom
    const res = await env.request('GET', '/v1/tenant', { token: await env.adminToken() })
    expect(res.status).toBe(500)
    expect(JSON.parse(await res.text())).toEqual({ code: 'interne-fout' })
    const last = JSON.parse(env.logs.at(-1)!)
    expect(last.e).toBe('TypeError')
    expect(env.logs.join('\n')).not.toContain('jana')
  })

  it('R4: rate_limits bevat nooit een IP-adres of oid in leesbare vorm', async () => {
    const { env } = await fullFlow()
    const rows = env.driver.raw.prepare('SELECT bucket FROM rate_limits').all() as { bucket: string }[]
    expect(rows.length).toBeGreaterThan(0)
    for (const { bucket } of rows) {
      expect(bucket).toMatch(/^(token|admin|intern):[A-Za-z0-9_-]{22}$/)
      expect(bucket).not.toContain(SERVICE_KEY.slice(0, 8))
      expect(bucket).not.toContain(CLIENT_IP)
      expect(bucket).not.toContain(OID_1.slice(0, 8))
    }
  })
})
