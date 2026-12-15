import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createTestEnv, responseValidator, type TestEnv } from './testkit'

// Spec licentie-API §10.1 (S1–S10) en §10.6 (C4, C5): het acceptatiecriterium "De API weigert
// requests met extra velden".

const validate = responseValidator()

async function json(res: Response) {
  return JSON.parse(await res.text())
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status)
  const body = await json(res)
  // C5: exact { code }, niets anders.
  expect(body).toEqual({ code })
  return body
}

async function seatCount(env: TestEnv) {
  return (env.driver.raw.prepare('SELECT count(*) AS n FROM seats').get() as { n: number }).n
}

describe('strikte validatie van POST /v1/token', () => {
  it('S1: geen body, geldig token: 200', async () => {
    const env = await createTestEnv()
    const res = await env.request('POST', '/v1/token', { token: await env.token() })
    expect(res.status).toBe(200)
    const body = await json(res)
    expect(validate('/v1/token', 'POST', 200, body).ok).toBe(true)
  })

  it('S2: body {} (ook met whitespace): 200', async () => {
    const env = await createTestEnv()
    for (const body of ['{}', ' { } \n']) {
      const res = await env.request('POST', '/v1/token', { token: await env.token(), body })
      expect(res.status).toBe(200)
    }
  })

  it.each(['{"x":1}', '{"token":"abc.def.ghi"}', '[]', 'null', '"{}"', '{} {}', '{"__proto__":{}}', '1', 'true', '{', '\u0000'])(
    'S3: body %j: 400 ongeldig-verzoek, en er wordt niets bewaard',
    async (body) => {
      const env = await createTestEnv()
      await expectError(await env.request('POST', '/v1/token', { token: await env.token(), body }), 400, 'ongeldig-verzoek')
      expect(await seatCount(env)).toBe(0)
    },
  )

  it('S3: ongeldige UTF-8 in de body: 400', async () => {
    const env = await createTestEnv()
    const res = await env.app.handle(
      new Request('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: new Uint8Array([0x7b, 0xff, 0x7d]) }),
    )
    await expectError(res, 400, 'ongeldig-verzoek')
  })

  it('S4: een body met de inhoud van een plan: 400, en de logregel bevat er niets van', async () => {
    const env = await createTestEnv()
    const fixture = readFileSync(fileURLToPath(new URL('../../../packages/core/fixtures/geldig/plan-v2.binnenzak', import.meta.url)), 'utf8').slice(0, 1500)
    const plan = JSON.stringify({ plan: fixture })
    const res = await env.request('POST', '/v1/token', { token: await env.token(), body: plan.slice(0, 2000) })
    await expectError(res, 400, 'ongeldig-verzoek')
    const log = env.logs.join('\n')
    expect(log).not.toContain('plan')
    for (const piece of fixture.match(/[A-Za-zÀ-ÿ]{6,}/g) ?? []) expect(log).not.toContain(piece)
    expect(Object.keys(JSON.parse(env.logs.at(-1)!)).sort()).toEqual(['m', 'ms', 'r', 's', 't'])
  })

  it('S5: body van 2049 bytes: 413, niet geparsed (ook zonder Content-Length)', async () => {
    const env = await createTestEnv()
    const big = '{' + ' '.repeat(2047) + '}'
    expect(new TextEncoder().encode(big).length).toBe(2049)
    await expectError(await env.request('POST', '/v1/token', { token: await env.token(), body: big }), 413, 'te-groot')
    // Gestreamd, zonder Content-Length: de body wordt na 2048 bytes afgebroken.
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{' + ' '.repeat(1500)))
        c.enqueue(new TextEncoder().encode(' '.repeat(1500) + '}'))
        c.close()
      },
    })
    const res = await env.app.handle(
      // @ts-expect-error duplex is nodig voor een stream-body in Node, maar staat niet in de DOM-types
      new Request('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: stream, duplex: 'half' }),
    )
    await expectError(res, 413, 'te-groot')
    // Een body van precies 2048 bytes is toegelaten (en hier dus `{}` met spaties).
    const max = '{' + ' '.repeat(2046) + '}'
    expect((await env.request('POST', '/v1/token', { token: await env.token(), body: max })).status).toBe(200)
  })

  it('S6: body met Content-Type text/plain: 415', async () => {
    const env = await createTestEnv()
    await expectError(
      await env.request('POST', '/v1/token', { token: await env.token(), body: '{}', headers: { 'Content-Type': 'text/plain' } }),
      415,
      'verkeerd-type',
    )
  })

  it('S10: Authorization van 8193 bytes: 431', async () => {
    const env = await createTestEnv()
    const res = await env.app.handle(new Request('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { Authorization: 'Bearer ' + 'a'.repeat(8186) } }))
    await expectError(res, 431, 'te-groot')
    expect(env.ms.state.calls).toBe(0)
  })

  it('een URL langer dan 2 KB: 413', async () => {
    const env = await createTestEnv()
    await expectError(await env.request('GET', '/v1/seats?cursor=' + 'a'.repeat(2100)), 413, 'te-groot')
  })

  it('een queryparameter op /v1/token: 400', async () => {
    const env = await createTestEnv()
    await expectError(await env.request('POST', '/v1/token?x=1', { token: await env.token() }), 400, 'ongeldig-verzoek')
  })
})

describe('strikte queryparameters (S7)', () => {
  it.each([
    '/v1/tenant?x=1',
    '/v1/tenant?',
    '/v1/seats?limit=10&limit=20',
    '/v1/seats?limit=0',
    '/v1/seats?limit=501',
    '/v1/seats?limit=01',
    '/v1/seats?limit=1.5',
    '/v1/seats?limit=-1',
    '/v1/seats?limit=',
    '/v1/seats?cursor=' + 'a'.repeat(65),
    '/v1/seats?cursor=a%2Fb',
    '/v1/seats?&limit=10',
    '/v1/seats?limit',
    '/v1/seats?LIMIT=10',
    '/v1/audit?limit=201',
    '/v1/audit?x=1',
    '/.well-known/jwks.json?x=1',
  ])('%s: 400', async (path) => {
    const env = await createTestEnv()
    const res = await env.request('GET', path, { token: await env.adminToken() })
    // `/v1/tenant?` heeft een lege query; de WHATWG-URL maakt daar geen query van.
    if (path === '/v1/tenant?') {
      expect(res.status).toBe(200)
      return
    }
    await expectError(res, 400, 'ongeldig-verzoek')
  })

  it('geldige parameters: 200', async () => {
    const env = await createTestEnv()
    for (const path of ['/v1/seats?limit=1', '/v1/seats?limit=500', '/v1/audit?limit=200&cursor=202703151000_AAAAAAAAAAAAAAAAAAAAAA', '/v1/seats?cursor=s_AAAAAAAAAAAAAAAAAAAAAA']) {
      expect((await env.request('GET', path, { token: await env.adminToken() })).status, path).toBe(200)
    }
  })

  it('validatie gebeurt vóór de tokencontrole (geen JWKS-fetch voor een ongeldig verzoek)', async () => {
    const env = await createTestEnv()
    await expectError(await env.request('GET', '/v1/seats?extra=1'), 400, 'ongeldig-verzoek')
    expect(env.ms.state.calls).toBe(0)
  })
})

describe('pad-ID en body bij vrijgeven (S8, S9)', () => {
  it.each(['abc', 's_' + 'a'.repeat(23), 's_' + 'a'.repeat(21), 'S_' + 'a'.repeat(22), 's_' + 'a'.repeat(21) + '%', ''])('S8: id %j: 400', async (id) => {
    const env = await createTestEnv()
    await expectError(await env.request('POST', `/v1/seats/${id}/release`, { token: await env.adminToken() }), 400, 'ongeldig-verzoek')
  })

  it('S9: body {"reason": ...}: 400, seat ongewijzigd, geen auditregel', async () => {
    const env = await createTestEnv()
    await env.request('POST', '/v1/token', { token: await env.token() })
    const seat = env.driver.raw.prepare('SELECT * FROM seats').get() as Record<string, unknown>
    const auditBefore = env.driver.raw.prepare('SELECT count(*) AS n FROM audit_log').get()
    const res = await env.request('POST', `/v1/seats/${seat.id}/release`, { token: await env.adminToken(), body: '{"reason":"vertrokken naar een andere dienst"}' })
    await expectError(res, 400, 'ongeldig-verzoek')
    expect(env.driver.raw.prepare('SELECT * FROM seats').get()).toEqual(seat)
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM audit_log').get()).toEqual(auditBefore)
  })
})

describe('methodes, paden en foutformaat (C4, C5)', () => {
  it('C4: DELETE /v1/token: 405 met Allow: POST, OPTIONS', async () => {
    const env = await createTestEnv()
    const res = await env.request('DELETE', '/v1/token')
    await expectError(res, 405, 'methode-niet-toegelaten')
    expect(res.headers.get('Allow')).toBe('POST, OPTIONS')
  })

  it('GET op /v1/seats/{id}/release en POST op /v1/seats: 405', async () => {
    const env = await createTestEnv()
    const r1 = await env.request('GET', '/v1/seats/s_AAAAAAAAAAAAAAAAAAAAAA/release')
    await expectError(r1, 405, 'methode-niet-toegelaten')
    expect(r1.headers.get('Allow')).toBe('POST, OPTIONS')
    const r2 = await env.request('POST', '/v1/seats')
    expect(r2.headers.get('Allow')).toBe('GET, OPTIONS')
  })

  it.each(['/', '/v1', '/v1/token/', '/V1/token', '/v1/tokens', '/v1/admin/seats', '/v1/tenants/onboard', '/openapi.yaml', '/v1/seats/x/y/release'])(
    'onbekend pad %s: 404',
    async (path) => {
      const env = await createTestEnv()
      await expectError(await env.request('POST', path), 404, 'niet-gevonden')
      expect(JSON.parse(env.logs.at(-1)!).r).toBe('?')
    },
  )

  it('C5: elke fout is exact { code } en citeert nooit de invoer', async () => {
    const env = await createTestEnv()
    const marker = 'MARKER-xyz-123'
    const cases: Response[] = [
      await env.request('POST', '/v1/token', { body: `{"${marker}":1}` }),
      await env.request('POST', '/v1/token', { token: marker + '.a.b' }),
      await env.request('GET', `/v1/seats?${marker.toLowerCase().replace(/[^a-z]/g, '')}=1`),
      await env.request('POST', `/v1/seats/${marker}/release`),
      await env.request('GET', `/${marker}`),
      await env.request('PUT', '/v1/token', { body: marker }),
    ]
    for (const res of cases) {
      const text = await res.text()
      expect(text).not.toContain(marker)
      expect(Object.keys(JSON.parse(text))).toEqual(['code'])
      expect(res.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(res.headers.get('Strict-Transport-Security')).toBe('max-age=31536000')
    }
    expect(env.logs.join('\n')).not.toContain(marker)
  })

  it('401 heeft WWW-Authenticate: Bearer', async () => {
    const env = await createTestEnv()
    const res = await env.request('POST', '/v1/token')
    await expectError(res, 401, 'ongeldig-sso-token')
    expect(res.headers.get('WWW-Authenticate')).toBe('Bearer')
  })
})
