import { describe, expect, it, vi } from 'vitest'
import { OID_2, T0, createTestEnv } from './testkit'
import { ADMIN_LIMIT_PER_HOUR, IP_LIMIT_PER_MINUTE, MAX_TRACKED_IPS, TOKEN_LIMIT_PER_HOUR, createIpLimiter } from './ratelimit'
import { importPepper } from './log'

// Spec licentie-API §7.2 en §10.6 (R1–R3).

describe('rate limiting', () => {
  it('R1: de 21e POST /v1/token binnen het uur van dezelfde gebruiker: 429 met Retry-After', async () => {
    const env = await createTestEnv()
    const token = await env.token()
    for (let i = 0; i < TOKEN_LIMIT_PER_HOUR; i++) {
      // Telkens een ander IP: we testen hier laag 2, niet laag 1.
      expect((await env.request('POST', '/v1/token', { token, ip: `198.51.100.${i}` })).status).toBe(200)
    }
    const res = await env.request('POST', '/v1/token', { token, ip: '198.51.100.99' })
    expect(res.status).toBe(429)
    expect(JSON.parse(await res.text())).toEqual({ code: 'te-veel-verzoeken' })
    // T0 is 10:00:00, dus het venster eindigt over precies een uur.
    expect(res.headers.get('Retry-After')).toBe('3600')
    // Na het venster weer toegelaten.
    env.clock.now = T0 + 60 * 60 * 1000
    expect((await env.request('POST', '/v1/token', { token: await env.token(), ip: '198.51.100.98' })).status).toBe(200)
  })

  it('R2: een andere gebruiker van dezelfde tenant: 200', async () => {
    const env = await createTestEnv()
    const token = await env.token()
    for (let i = 0; i <= TOKEN_LIMIT_PER_HOUR; i++) await env.request('POST', '/v1/token', { token, ip: `198.51.100.${i}` })
    expect((await env.request('POST', '/v1/token', { token: await env.token({ oid: OID_2 }), ip: '198.51.100.200' })).status).toBe(200)
  })

  it('beheer-endpoints delen één limiet van 300 per uur, los van /v1/token', async () => {
    const env = await createTestEnv()
    const admin = await env.adminToken({ roles: ['Binnenzak.Admin', 'Binnenzak.User'] })
    for (let i = 0; i < ADMIN_LIMIT_PER_HOUR; i++) {
      const path = ['/v1/tenant', '/v1/seats', '/v1/audit'][i % 3]
      expect((await env.request('GET', path, { token: admin, ip: `10.0.${Math.floor(i / 25)}.${i % 25}` })).status).toBe(200)
    }
    expect((await env.request('GET', '/v1/audit', { token: admin, ip: '10.9.9.9' })).status).toBe(429)
    expect((await env.request('POST', '/v1/token', { token: admin, ip: '10.9.9.8' })).status).toBe(200)
  })

  it('R3: het 31e request per minuut van hetzelfde IP vóór de validatie: 429, geen JWKS-fetch, geen RSA', async () => {
    const env = await createTestEnv()
    const spy = vi.spyOn(crypto.subtle, 'verify')
    try {
      for (let i = 0; i < IP_LIMIT_PER_MINUTE; i++) {
        expect((await env.request('POST', '/v1/token', { ip: '203.0.113.5' })).status).toBe(401)
      }
      const callsBefore = env.ms.state.calls
      const verifiesBefore = spy.mock.calls.length
      const res = await env.request('POST', '/v1/token', { token: await env.token(), ip: '203.0.113.5' })
      expect(res.status).toBe(429)
      expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
      expect(env.ms.state.calls).toBe(callsBefore)
      expect(spy.mock.calls.length).toBe(verifiesBefore)
      // Een ander IP is niet getroffen.
      expect((await env.request('POST', '/v1/token', { token: await env.token(), ip: '203.0.113.6' })).status).toBe(200)
      // Een minuut later weer toegelaten.
      env.clock.now += 60_000
      expect((await env.request('POST', '/v1/token', { token: await env.token(), ip: '203.0.113.5' })).status).toBe(200)
    } finally {
      spy.mockRestore()
    }
  })

  it('zonder IP geldt laag 1 niet (geen gedeelde teller die iedereen buitensluit)', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < IP_LIMIT_PER_MINUTE + 5; i++) {
      const res = await env.app.handle(new Request('https://api.binnenzak.be/v1/token', { method: 'POST' }), { clientIp: null })
      expect(res.status).toBe(401)
    }
  })
})

// #96: bij meer dan MAX_TRACKED_IPS adressen wiste `clear()` alle tellers, waardoor een aanvaller
// met genoeg adressen zijn eigen blokkering kon opheffen. Nu verdwijnt alleen de oudste teller.
describe('IP-limiet: LRU in plaats van alles wissen (#96)', () => {
  const ip = (i: number) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`
  const status = (p: Promise<void>) => p.then(() => 200, (e: { status: number }) => e.status)

  it('een geblokkeerd IP blijft geblokkeerd als er daarna 10.000 andere IP\'s komen; het oudste andere IP verdwijnt', async () => {
    expect(MAX_TRACKED_IPS).toBe(10_000)
    const clock = { now: T0 }
    const limiter = createIpLimiter(await importPepper(new Uint8Array(32).fill(7)), () => clock.now)
    const A = '203.0.113.5'
    for (let i = 0; i < IP_LIMIT_PER_MINUTE; i++) expect(await status(limiter.check(A))).toBe(200)
    expect(await status(limiter.check(A))).toBe(429)

    // 9.999 andere IP's: samen met A precies vol.
    for (let i = 0; i < MAX_TRACKED_IPS - 1; i++) await limiter.check(ip(i))
    expect(limiter.trackedCount()).toBe(MAX_TRACKED_IPS)
    // A doet opnieuw een request: nog altijd 429, en A is nu de recentste.
    expect(await status(limiter.check(A))).toBe(429)
    // Nog één nieuw IP: het oudste ANDERE IP (ip(0)) moet wijken, niet A en niet alles.
    await limiter.check('198.51.100.250')
    expect(limiter.trackedCount()).toBe(MAX_TRACKED_IPS)
    expect(await status(limiter.check(A))).toBe(429)
    // ip(1) had al één request en telt verder; ip(0) is vergeten en begint opnieuw.
    for (let i = 1; i < IP_LIMIT_PER_MINUTE; i++) expect(await status(limiter.check(ip(1)))).toBe(200)
    expect(await status(limiter.check(ip(1)))).toBe(429)
    expect(limiter.trackedCount()).toBe(MAX_TRACKED_IPS)
  })

  it('de map wordt nooit groter dan MAX_TRACKED_IPS', async () => {
    const clock = { now: T0 }
    const limiter = createIpLimiter(await importPepper(new Uint8Array(32).fill(7)), () => clock.now)
    let max = 0
    for (let i = 0; i < MAX_TRACKED_IPS + 500; i++) {
      await limiter.check(ip(i))
      max = Math.max(max, limiter.trackedCount())
      // Een nieuw venster voor een gekend IP maakt ook geen extra plaats in beslag.
      if (i === MAX_TRACKED_IPS + 100) clock.now += 60_000
    }
    expect(max).toBe(MAX_TRACKED_IPS)
  })
})

