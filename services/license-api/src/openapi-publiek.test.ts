import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { INTERNE_COMPONENTEN, publiekeOpenapi } from './openapiPubliek'
import { IP_LIMIT_PER_MINUTE } from './ratelimit'
import { APP_ORIGIN, OPENAPI_PATH, createTestEnv } from './testkit'

// Spec licentie-API §4 en §11 punt 7 (B-43, #118): GET /openapi.yaml, zonder authenticatie en
// zonder inhoud, met dezelfde security headers en rate limiting als de rest van de API.

describe('GET /openapi.yaml', () => {
  it('geeft de publieke versie van het bestand uit de repo, als application/yaml', async () => {
    const env = await createTestEnv()
    const res = await env.request('GET', '/openapi.yaml')
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/yaml')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect(await res.text()).toBe(publiekeOpenapi(readFileSync(OPENAPI_PATH, 'utf8')))
  })

  it('toont het interne endpoint van de meldingsdienst en zijn dienstsleutel niet', async () => {
    const env = await createTestEnv()
    const tekst = await (await env.request('GET', '/openapi.yaml')).text()
    for (const verboden of ['/v1/intern', 'MELDINGEN_DIENSTSLEUTEL', 'dienstsleutel', 'listTierAggregates', 'TierAggregate', 'InternLimit']) {
      expect(tekst).not.toContain(verboden)
    }
    const doc = parse(tekst) as {
      paths: Record<string, unknown>
      components: Record<string, Record<string, unknown>>
    }
    // De publieke endpoints staan er wel allemaal.
    const volledig = parse(readFileSync(OPENAPI_PATH, 'utf8')) as typeof doc
    const publiek = Object.keys(volledig.paths).filter((p) => !p.startsWith('/v1/intern/'))
    expect(Object.keys(doc.paths)).toEqual(publiek)
    // Elke $ref wijst naar een component die er nog staat.
    for (const [, sectie, naam] of tekst.matchAll(/\$ref: '#\/components\/([A-Za-z]+)\/([A-Za-z]+)'/g)) {
      expect(doc.components[sectie]?.[naam], `${sectie}/${naam}`).toBeDefined()
    }
    // De weggelaten componenten zijn ook echt weg, en de rest is ongewijzigd.
    for (const [sectie, namen] of Object.entries(INTERNE_COMPONENTEN)) {
      for (const naam of namen) expect(doc.components[sectie]?.[naam]).toBeUndefined()
      for (const naam of Object.keys(volledig.components[sectie] ?? {})) {
        if (!namen.includes(naam)) expect(doc.components[sectie]?.[naam]).toEqual(volledig.components[sectie][naam])
      }
    }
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
