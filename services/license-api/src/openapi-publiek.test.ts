import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { IP_LIMIT_PER_MINUTE } from './ratelimit'
import { APP_ORIGIN, OPENAPI_PATH, createTestEnv } from './testkit'

// Spec licentie-API §4 en §11 punt 7 (B-43, #118): GET /openapi.yaml, zonder authenticatie en
// zonder inhoud, met dezelfde security headers en rate limiting als de rest van de API.

describe('GET /openapi.yaml', () => {
  it('geeft het bestand uit de repo, byte voor byte, als application/yaml', async () => {
    const env = await createTestEnv()
    const res = await env.request('GET', '/openapi.yaml')
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/yaml')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect(await res.text()).toBe(readFileSync(OPENAPI_PATH, 'utf8'))
  })

  it('vereist geen authenticatie, geeft geen CORS-wildcard, en een vreemde origin krijgt 403 (spec §2)', async () => {
    const env = await createTestEnv()
    const res = await env.request('GET', '/openapi.yaml', { headers: { Origin: APP_ORIGIN } })
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN)
    const other = await env.request('GET', '/openapi.yaml', { headers: { Origin: 'https://wie-dan-ook.example' } })
    expect(other.status).toBe(403)
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('heeft de security headers van de rest van de API', async () => {
    const env = await createTestEnv()
    const res = await env.request('GET', '/openapi.yaml')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(res.headers.get('Strict-Transport-Security')).toBe('max-age=31536000')
  })

  it('het 31e request per minuut van hetzelfde IP: 429 met Retry-After, en een ander IP is niet getroffen', async () => {
    const env = await createTestEnv()
    for (let i = 0; i < IP_LIMIT_PER_MINUTE; i++) {
      expect((await env.request('GET', '/openapi.yaml', { ip: '203.0.113.20' })).status).toBe(200)
    }
    const res = await env.request('GET', '/openapi.yaml', { ip: '203.0.113.20' })
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect((await env.request('GET', '/openapi.yaml', { ip: '203.0.113.21' })).status).toBe(200)
  })

  it('een queryparameter of een POST krijgt de gewone fouten', async () => {
    const env = await createTestEnv()
    const q = await env.request('GET', '/openapi.yaml?x=1')
    expect(q.status).toBe(400)
    expect(await q.json()).toEqual({ code: 'ongeldig-verzoek' })
    const post = await env.request('POST', '/openapi.yaml')
    expect(post.status).toBe(405)
    expect(post.headers.get('Allow')).toBe('GET, OPTIONS')
  })
})
