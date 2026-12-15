import { describe, expect, it } from 'vitest'
import { APP_ORIGIN, createTestEnv } from './testkit'
import { loadConfig } from './config'

// Spec licentie-API §2 en §10.6 (C1–C3), §9 (configuratie, fail closed).

const preflight = (origin: string, method = 'POST', headers = 'authorization, content-type') => ({
  Origin: origin,
  'Access-Control-Request-Method': method,
  'Access-Control-Request-Headers': headers,
})

describe('CORS', () => {
  it('C1: preflight van de app-origin uit de configuratie: 204 met de juiste headers, zonder Allow-Credentials', async () => {
    const env = await createTestEnv()
    const res = await env.request('OPTIONS', '/v1/token', { headers: preflight(APP_ORIGIN) })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN)
    expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST')
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('Authorization, Content-Type')
    expect(res.headers.get('Access-Control-Max-Age')).toBe('600')
    expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull()
    expect(res.headers.get('Vary')).toBe('Origin')
    expect(await res.text()).toBe('')
  })

  it('C1: het antwoord op een toegelaten origin heeft Allow-Origin = die origin, ook bij een fout', async () => {
    const env = await createTestEnv()
    const ok = await env.request('POST', '/v1/token', { token: await env.token(), headers: { Origin: APP_ORIGIN } })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN)
    expect(ok.headers.get('Access-Control-Allow-Credentials')).toBeNull()
    const err = await env.request('POST', '/v1/token', { headers: { Origin: APP_ORIGIN } })
    expect(err.status).toBe(401)
    expect(err.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN)
  })

  it.each([
    preflight('https://evil.example'),
    preflight(APP_ORIGIN + '.evil.example'),
    preflight(APP_ORIGIN.replace('https:', 'http:')),
    preflight('null'),
    preflight(APP_ORIGIN, 'DELETE'),
    preflight(APP_ORIGIN, 'POST', 'authorization, x-custom'),
    preflight(APP_ORIGIN, 'POST', 'cookie'),
    { 'Access-Control-Request-Method': 'POST' },
  ])('C2: preflight %j: 403 zonder CORS-headers', async (headers) => {
    const env = await createTestEnv()
    const res = await env.request('OPTIONS', '/v1/token', { headers })
    expect(res.status).toBe(403)
    expect(JSON.parse(await res.text())).toEqual({ code: 'origin-niet-toegelaten' })
    for (const h of ['Access-Control-Allow-Origin', 'Access-Control-Allow-Methods', 'Access-Control-Allow-Headers']) expect(res.headers.get(h)).toBeNull()
  })

  it('een gewoon request van een vreemde origin: 403, zonder het token te bekijken', async () => {
    const env = await createTestEnv()
    const res = await env.request('POST', '/v1/token', { token: await env.token(), headers: { Origin: 'https://evil.example' } })
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(env.ms.state.calls).toBe(0)
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM seats').get()).toEqual({ n: 0 })
  })

  it('C3: GET /.well-known/jwks.json: Allow-Origin *, max-age=3600, inhoud byte voor byte', async () => {
    const env = await createTestEnv()
    const res = await env.request('GET', '/.well-known/jwks.json', { headers: { Origin: 'https://wie-dan-ook.example' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    expect(await res.text()).toBe(env.signing.jwksText)
  })

  it('C3: zonder injectie levert de API packages/license/jwks.json', async () => {
    const { createApp } = await import('./app')
    const real = (await import('@binnenzak/license/jwks.json?raw')).default
    const env = await createTestEnv()
    const app = createApp({
      env: { ENTRA_AUDIENCE: '11111111-2222-4333-8444-555555555555', ALLOWED_ORIGINS: APP_ORIGIN, LICENSE_SIGNING_JWK: env.signing.privateJwkText, LOG_PEPPER: 'A'.repeat(43) },
      repository: env.repo,
      fetch: env.ms.fetch,
      log: () => {},
    })
    const res = await app.handle(new Request('https://api.binnenzak.be/.well-known/jwks.json'))
    expect(await res.text()).toBe(real)
  })

  it('geen Access-Control-Allow-Origin: * op /v1/*', async () => {
    const env = await createTestEnv()
    for (const [m, p] of [
      ['POST', '/v1/token'],
      ['GET', '/v1/tenant'],
      ['GET', '/v1/seats'],
      ['GET', '/v1/audit'],
      ['GET', '/v1/intern/staffels'],
    ]) {
      const res = await env.request(m, p, { headers: { Origin: APP_ORIGIN } })
      expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe('*')
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
  })
})

describe('configuratie (spec §9)', () => {
  const valid = {
    ENTRA_AUDIENCE: '11111111-2222-4333-8444-555555555555',
    ALLOWED_ORIGINS: 'https://app.binnenzak.be, https://binnenzak.b-cdn.net',
    LICENSE_SIGNING_JWK: '{}',
    LOG_PEPPER: 'A'.repeat(43),
  }

  it('aanvaardt een volledige configuratie', () => {
    const r = loadConfig(valid)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.config.allowedOrigins).toEqual(['https://app.binnenzak.be', 'https://binnenzak.b-cdn.net'])
    // De dienstsleutel is optioneel (#20): zonder blijft de configuratie geldig.
    if (r.ok) expect([r.config.serviceKey, r.config.serviceKeyState]).toEqual([null, 'ontbreekt'])
  })

  it.each([
    ['B'.repeat(42) + 'A', 'ok'],
    ['B'.repeat(43), 'ongeldig'], // niet canoniek: de laatste 2 bits zijn niet 0,
    ['kort', 'ongeldig'],
    ['B'.repeat(44), 'ongeldig'],
    ['A'.repeat(43), 'ongeldig'], // gelijk aan LOG_PEPPER
    [' ', 'ontbreekt'],
  ])('MELDINGEN_DIENSTSLEUTEL = %j: %s, en de rest van de configuratie blijft geldig', (value, state) => {
    const r = loadConfig({ ...valid, MELDINGEN_DIENSTSLEUTEL: value })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.config.serviceKeyState).toBe(state)
      expect(r.config.serviceKey).toBe(state === 'ok' ? value : null)
    }
  })

  it.each([
    ['ENTRA_AUDIENCE', undefined],
    ['ENTRA_AUDIENCE', 'api://binnenzak'],
    ['ENTRA_AUDIENCE', '00000003-0000-0000-C000-000000000000'],
    ['ALLOWED_ORIGINS', '*'],
    ['ALLOWED_ORIGINS', 'http://app.binnenzak.be'],
    ['ALLOWED_ORIGINS', 'https://app.binnenzak.be/'],
    ['ALLOWED_ORIGINS', ''],
    ['LICENSE_SIGNING_JWK', ' '],
    ['LOG_PEPPER', 'kort'],
    ['LOG_PEPPER', undefined],
  ])('%s = %j: niet ok, met alleen de naam', (name, value) => {
    const r = loadConfig({ ...valid, [name]: value })
    expect(r).toEqual({ ok: false, missing: name })
  })

  it('een onvolledige configuratie: elk request 503, en de log noemt alleen de naam', async () => {
    const env = await createTestEnv({ env: { LOG_PEPPER: 'geheim-maar-te-kort' } })
    for (const [m, p] of [
      ['GET', '/.well-known/jwks.json'],
      ['POST', '/v1/token'],
      ['GET', '/v1/tenant'],
    ]) {
      const res = await env.request(m, p, { token: await env.token() })
      expect(res.status).toBe(503)
      expect(JSON.parse(await res.text())).toEqual({ code: 'tijdelijk-niet-beschikbaar' })
    }
    expect(env.logs[0]).toMatch(/^\{"t":\d+,"cfg":"LOG_PEPPER"\}$/)
    expect(env.logs.join('\n')).not.toContain('geheim-maar-te-kort')
  })

  it('zonder database: 503', async () => {
    const { createApp } = await import('./app')
    const env = await createTestEnv()
    const logs: string[] = []
    const app = createApp({
      env: { ENTRA_AUDIENCE: '11111111-2222-4333-8444-555555555555', ALLOWED_ORIGINS: APP_ORIGIN, LICENSE_SIGNING_JWK: env.signing.privateJwkText, LOG_PEPPER: 'A'.repeat(43) },
      repository: null,
      fetch: env.ms.fetch,
      log: (l) => logs.push(l),
    })
    expect((await app.handle(new Request('https://api.binnenzak.be/.well-known/jwks.json'))).status).toBe(503)
    expect(JSON.parse(logs[0]).cfg).toBe('DATABASE_URL')
  })

  it('een database die niet bereikbaar is: 503', async () => {
    const { DatabaseUnavailable } = await import('./db/repository')
    const env = await createTestEnv()
    env.repo.findTenant = async () => {
      throw new DatabaseUnavailable()
    }
    const res = await env.request('GET', '/v1/tenant', { token: await env.adminToken() })
    expect(res.status).toBe(503)
  })
})
