import { describe, expect, it } from 'vitest'
import { base64urlEncode } from '@binnenzak/license'
import { createEntraVerifier, MICROSOFT_JWKS_URL } from './entra'
import {
  AUDIENCE,
  OID_1,
  PII,
  T0,
  TID_A,
  TID_UNKNOWN,
  createRsaKey,
  createTestEnv,
  entraClaims,
  microsoftJwks,
  mintEntraToken,
  type RsaKey,
} from './testkit'

// Spec licentie-API §10.2 (E1–E20) en §10.3 (P4): het acceptatiecriterium "Het Entra ID-token
// wordt correct gevalideerd: issuer, audience, tenant en app-rol".

async function code(res: Response) {
  return { status: res.status, body: JSON.parse(await res.text()) }
}

const enc = (v: unknown) => base64urlEncode(new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v)))

async function rowCounts(env: Awaited<ReturnType<typeof createTestEnv>>) {
  const n = (t: string) => (env.driver.raw.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n
  return { seats: n('seats'), audit: n('audit_log'), rate: n('rate_limits') }
}

describe('Entra-token via POST /v1/token', () => {
  it('E1: geldig token, rol Binnenzak.User, gekende tenant: 200', async () => {
    const env = await createTestEnv()
    const res = await env.request('POST', '/v1/token', { token: await env.token() })
    expect(res.status).toBe(200)
    expect(env.ms.state.urls).toEqual([MICROSOFT_JWKS_URL])
  })

  it('E2: iss met een andere tid dan de claim tid: 401', async () => {
    const env = await createTestEnv()
    const token = await env.token({ iss: `https://login.microsoftonline.com/${TID_UNKNOWN}/v2.0` })
    expect(await code(await env.request('POST', '/v1/token', { token }))).toEqual({ status: 401, body: { code: 'ongeldig-sso-token' } })
  })

  it.each([
    `https://sts.windows.net/${TID_A}/`,
    `https://login.microsoftonline.com/${TID_A}/v2.0/`,
    `https://login.microsoftonline.com/${TID_A.toUpperCase()}/v2.0`,
    'https://login.microsoftonline.com/common/v2.0',
    `http://login.microsoftonline.com/${TID_A}/v2.0`,
  ])('E3: iss %s: 401', async (iss) => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ iss }) })).status).toBe(401)
  })

  it.each(['https://graph.microsoft.com', '00000003-0000-0000-c000-000000000000'])('E4: aud = Graph (%s): 401, en het token komt in geen log', async (aud) => {
    const env = await createTestEnv()
    const token = await env.token({ aud })
    expect((await env.request('POST', '/v1/token', { token })).status).toBe(401)
    const logs = env.logs.join('\n')
    for (const part of token.split('.')) expect(logs).not.toContain(part.slice(0, 20))
  })

  it.each([[[AUDIENCE]], ['22222222-2222-4333-8444-555555555555'], [`api://${AUDIENCE}`], [undefined]])('E5: aud %j: 401', async (aud) => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ aud }) })).status).toBe(401)
  })

  it.each(['1.0', 2, undefined])('E6: ver %j: 401', async (ver) => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ ver }) })).status).toBe(401)
  })

  it.each([
    [{ scp: undefined, idtyp: 'app' }],
    [{ scp: 'User.Read' }],
    [{ scp: 'license.readx' }],
    [{ scp: '' }],
    [{ scp: ['license.read'] }],
  ])('E7: scope %j: 401', async (over) => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token(over) })).status).toBe(401)
  })

  it('E7: scp met meerdere scopes, waaronder license.read: 200', async () => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ scp: 'openid license.read profile' }) })).status).toBe(200)
  })

  it.each([[undefined], [[]], [['Binnenzak.Admin']], [['binnenzak.user']], [['Binnenzak.User ']]])('E8: roles %j op /v1/token: 403 geen-app-rol', async (roles) => {
    const env = await createTestEnv()
    expect(await code(await env.request('POST', '/v1/token', { token: await env.token({ roles }) }))).toEqual({
      status: 403,
      body: { code: 'geen-app-rol' },
    })
    expect(await rowCounts(env)).toEqual({ seats: 0, audit: 0, rate: 0 })
  })

  it('E8: roles geen array: 401', async () => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ roles: 'Binnenzak.User' }) })).status).toBe(401)
  })

  it.each(['/v1/seats', '/v1/tenant', '/v1/audit'])('E9: Binnenzak.User op %s: 403 geen-app-rol', async (path) => {
    const env = await createTestEnv()
    expect(await code(await env.request('GET', path, { token: await env.token() }))).toEqual({ status: 403, body: { code: 'geen-app-rol' } })
  })

  it('E9: Binnenzak.User kan geen seat vrijgeven', async () => {
    const env = await createTestEnv()
    await env.request('POST', '/v1/token', { token: await env.token() })
    const seat = env.driver.raw.prepare('SELECT id FROM seats').get() as { id: string }
    expect((await env.request('POST', `/v1/seats/${seat.id}/release`, { token: await env.token() })).status).toBe(403)
  })

  it('E10: onbekende tid: 403 tenant-onbekend, geen enkele rij geschreven', async () => {
    const env = await createTestEnv()
    const before = await rowCounts(env)
    const res = await env.request('POST', '/v1/token', { token: await env.token({ tid: TID_UNKNOWN }) })
    expect(await code(res)).toEqual({ status: 403, body: { code: 'tenant-onbekend' } })
    expect(await rowCounts(env)).toEqual(before)
    // Ook geen tenantreferentie in de log: er is geen tenant.
    expect(JSON.parse(env.logs.at(-1)!).tr).toBeUndefined()
  })

  it('E11: verlopen (exp = nu − 301 s) of nog niet geldig (nbf = nu + 301 s): 401', async () => {
    const env = await createTestEnv()
    const now = Math.floor(T0 / 1000)
    expect((await env.request('POST', '/v1/token', { token: await env.token({ exp: now - 301 }) })).status).toBe(401)
    expect((await env.request('POST', '/v1/token', { token: await env.token({ exp: now - 300 }) })).status).toBe(401)
    expect((await env.request('POST', '/v1/token', { token: await env.token({ nbf: now + 301 }) })).status).toBe(401)
    expect((await env.request('POST', '/v1/token', { token: await env.token({ iat: now + 301 }) })).status).toBe(401)
  })

  it('E12: exp = nu − 299 s (binnen de klokmarge): 200', async () => {
    const env = await createTestEnv()
    const now = Math.floor(T0 / 1000)
    expect((await env.request('POST', '/v1/token', { token: await env.token({ exp: now - 299 }) })).status).toBe(200)
    expect((await env.request('POST', '/v1/token', { token: await env.token({ nbf: now + 299 }) })).status).toBe(200)
  })

  it.each([['1.5'], [null], [undefined], [Number.MAX_SAFE_INTEGER + 2]])('exp %j: 401', async (exp) => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ exp }) })).status).toBe(401)
  })

  it('E13: alg none: 401', async () => {
    const env = await createTestEnv()
    const token = `${enc({ alg: 'none', typ: 'JWT', kid: env.entraKey.kid })}.${enc(entraClaims())}.`
    expect((await env.request('POST', '/v1/token', { token })).status).toBe(401)
    const token2 = `${enc({ alg: 'none', typ: 'JWT', kid: env.entraKey.kid })}.${enc(entraClaims())}.AAAA`
    expect((await env.request('POST', '/v1/token', { token: token2 })).status).toBe(401)
  })

  it('E13: alg HS256 met de publieke sleutel als geheim: 401', async () => {
    const env = await createTestEnv()
    const header = enc({ alg: 'HS256', typ: 'JWT', kid: env.entraKey.kid })
    const payload = enc(entraClaims())
    const secret = new TextEncoder().encode(JSON.stringify(env.entraKey.jwk))
    const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${payload}`)))
    expect((await env.request('POST', '/v1/token', { token: `${header}.${payload}.${base64urlEncode(sig)}` })).status).toBe(401)
  })

  it('E13: alg ES256, PS256, RS512 of rs256 met een geldige RS256-handtekening: 401', async () => {
    const env = await createTestEnv()
    for (const alg of ['ES256', 'PS256', 'RS512', 'rs256']) {
      const token = await mintEntraToken(env.entraKey, entraClaims(), { typ: 'JWT', alg, kid: env.entraKey.kid })
      expect((await env.request('POST', '/v1/token', { token })).status, alg).toBe(401)
    }
  })

  it.each(['jku', 'jwk', 'x5u', 'x5c', 'crit', 'nonce', 'cty', 'b64', 'zip', '__proto__'])('E14: header met %s: 401', async (field) => {
    const env = await createTestEnv()
    const header = JSON.parse(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: env.entraKey.kid }))
    header[field] = field === 'crit' ? ['exp'] : 'x'
    const token = await mintEntraToken(env.entraKey, entraClaims(), field === '__proto__' ? `{"typ":"JWT","alg":"RS256","kid":"${env.entraKey.kid}","__proto__":{}}` : header)
    expect((await env.request('POST', '/v1/token', { token })).status).toBe(401)
  })

  it('E14: header typ anders dan JWT, of zonder kid: 401', async () => {
    const env = await createTestEnv()
    for (const header of [
      { typ: 'at+jwt', alg: 'RS256', kid: env.entraKey.kid },
      { typ: 'JWT', alg: 'RS256' },
      { typ: 'JWT', alg: 'RS256', kid: '../../etc' },
    ]) {
      expect((await env.request('POST', '/v1/token', { token: await mintEntraToken(env.entraKey, entraClaims(), header) })).status).toBe(401)
    }
  })

  it('E15: handtekening van een andere RSA-sleutel met dezelfde kid: 401', async () => {
    const env = await createTestEnv()
    const attacker = await createRsaKey(env.entraKey.kid)
    expect((await env.request('POST', '/v1/token', { token: await mintEntraToken(attacker, entraClaims()) })).status).toBe(401)
  })

  it('E15: gewijzigde payload na het tekenen: 401', async () => {
    const env = await createTestEnv()
    const [h, , s] = (await env.token()).split('.')
    const forged = `${h}.${enc(entraClaims({ roles: ['Binnenzak.Admin'] }))}.${s}`
    expect((await env.request('GET', '/v1/tenant', { token: forged })).status).toBe(401)
  })

  it('E16: onbekende kid haalt de JWKS één keer opnieuw op, een tweede binnen 5 minuten niet', async () => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token() })).status).toBe(200)
    expect(env.ms.state.calls).toBe(1)
    env.clock.now += 6 * 60 * 1000
    const stranger1 = await createRsaKey('onbekend-1')
    const stranger2 = await createRsaKey('onbekend-2')
    expect((await env.request('POST', '/v1/token', { token: await mintEntraToken(stranger1, entraClaims({}, env.clock.now)) })).status).toBe(401)
    expect(env.ms.state.calls).toBe(2)
    env.clock.now += 60 * 1000
    expect((await env.request('POST', '/v1/token', { token: await mintEntraToken(stranger2, entraClaims({}, env.clock.now)) })).status).toBe(401)
    expect(env.ms.state.calls).toBe(2)
  })

  it('E16: een geroteerde sleutel van Microsoft wordt na het opnieuw ophalen aanvaard', async () => {
    const env = await createTestEnv()
    await env.request('POST', '/v1/token', { token: await env.token() })
    const rotated = await createRsaKey('ms-key-2')
    env.ms.state.keys.push(rotated.jwk)
    env.clock.now += 6 * 60 * 1000
    expect((await env.request('POST', '/v1/token', { token: await mintEntraToken(rotated, entraClaims({}, env.clock.now)) })).status).toBe(200)
  })

  it('E17: JWKS van Microsoft niet bereikbaar, lege cache: 503', async () => {
    const env = await createTestEnv()
    env.ms.state.fail = true
    expect(await code(await env.request('POST', '/v1/token', { token: await env.token() }))).toEqual({
      status: 503,
      body: { code: 'tijdelijk-niet-beschikbaar' },
    })
  })

  it('E17: JWKS niet bereikbaar, maar wel een cache: de gekende sleutel blijft werken', async () => {
    const env = await createTestEnv()
    await env.request('POST', '/v1/token', { token: await env.token() })
    env.ms.state.fail = true
    env.clock.now += 25 * 60 * 60 * 1000
    expect((await env.request('POST', '/v1/token', { token: await env.token() })).status).toBe(200)
  })

  it.each([
    { oid: 'jana.peeters@voorbeeld-voorziening.test' },
    { oid: '0000000A-0000-4000-8000-00000000000B' },
    { oid: undefined },
    { tid: 'voorbeeld-voorziening.onmicrosoft.com' },
  ])('E18: oid of tid geen GUID (%j): 401', async (over) => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token(over) })).status).toBe(401)
    expect(await rowCounts(env)).toEqual({ seats: 0, audit: 0, rate: 0 })
  })

  it('E19: RSA-sleutel van 1024 bits in de JWKS: 401', async () => {
    const env = await createTestEnv()
    const weak = await createRsaKey('zwak', 1024)
    env.ms.state.keys = [weak.jwk]
    expect((await env.request('POST', '/v1/token', { token: await mintEntraToken(weak, entraClaims()) })).status).toBe(401)
  })

  it('E20: azp = onze client-ID (ENTRA_AUDIENCE): 200', async () => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ azp: AUDIENCE }) })).status).toBe(200)
  })

  // Consent-phishing (#96): een andere app met toestemming voor license.read krijgt een token met
  // onze aud, maar met haar eigen client-ID in azp. Die mag geen seats of audit lezen.
  it('E20: azp van een andere app, ook met rol Binnenzak.Admin: 401, niets geschreven', async () => {
    const env = await createTestEnv()
    const vreemd = '99999999-2222-4333-8444-555555555555'
    expect(await code(await env.request('POST', '/v1/token', { token: await env.token({ azp: vreemd }) }))).toEqual({
      status: 401,
      body: { code: 'ongeldig-sso-token' },
    })
    for (const path of ['/v1/seats', '/v1/audit', '/v1/tenant']) {
      expect((await env.request('GET', path, { token: await env.adminToken({ azp: vreemd }) })).status, path).toBe(401)
    }
    expect(await rowCounts(env)).toEqual({ seats: 0, audit: 0, rate: 0 })
  })

  it.each([[undefined], [[AUDIENCE]], [1], [null], [`${AUDIENCE} `], [`api://${AUDIENCE}`]])('E20: azp %j: 401', async (azp) => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ azp }) })).status).toBe(401)
  })

  it('E20: appid = onze client-ID maar geen azp (v1-claim in een v2-token): 401', async () => {
    const env = await createTestEnv()
    expect((await env.request('POST', '/v1/token', { token: await env.token({ azp: undefined, appid: AUDIENCE }) })).status).toBe(401)
  })

  // Een spatie op het einde stript de Fetch-standaard al uit de headerwaarde; die test zou niets bewijzen.
  it('een token zonder Bearer-schema, met spaties of met vier delen: 401', async () => {
    const env = await createTestEnv()
    const token = await env.token()
    for (const auth of [token, `bearer ${token}`, `Bearer  ${token}`, `Bearer ${token}.x`, `Basic ${token}`, 'Bearer ']) {
      const res = await env.app.handle(new Request('https://api.binnenzak.be/v1/token', { method: 'POST', headers: { Authorization: auth } }))
      expect(res.status).toBe(401)
    }
  })
})

describe('createEntraVerifier (P4)', () => {
  async function verifier(key: RsaKey) {
    const ms = microsoftJwks([key])
    return { ms, v: createEntraVerifier({ audience: AUDIENCE, fetch: ms.fetch, now: () => T0 }) }
  }

  it('P4: geeft precies tid, oid, roles en exp terug, geen naam of e-mail', async () => {
    const key = await createRsaKey('k')
    const { v } = await verifier(key)
    const identity = await v.verify(`Bearer ${await mintEntraToken(key, entraClaims())}`)
    expect(Object.keys(identity).sort()).toEqual(['exp', 'oid', 'roles', 'tid'])
    expect(identity).toEqual({ tid: TID_A, oid: OID_1, roles: ['Binnenzak.User'], exp: Math.floor(T0 / 1000) + 3600 })
    const text = JSON.stringify(identity)
    for (const value of Object.values(PII)) expect(text).not.toContain(value)
  })

  it('negeert een JWKS-sleutel met use: enc of een kty anders dan RSA', async () => {
    const key = await createRsaKey('k')
    const ms = microsoftJwks([key])
    ms.state.keys = [{ ...key.jwk, use: 'enc' }]
    const v = createEntraVerifier({ audience: AUDIENCE, fetch: ms.fetch, now: () => T0 })
    await expect(v.verify(`Bearer ${await mintEntraToken(key, entraClaims())}`)).rejects.toMatchObject({ status: 401 })
    ms.state.keys = [{ ...key.jwk, kty: 'EC' }]
    const v2 = createEntraVerifier({ audience: AUDIENCE, fetch: ms.fetch, now: () => T0 })
    await expect(v2.verify(`Bearer ${await mintEntraToken(key, entraClaims())}`)).rejects.toMatchObject({ status: 401 })
  })

  it('een kapotte JWKS-respons geeft 503 bij een lege cache', async () => {
    const key = await createRsaKey('k')
    for (const body of ['niet-json', '[]', '{"keys":"x"}', 'x'.repeat(300 * 1024)]) {
      const fetchFn = (async () => new Response(body, { status: 200 })) as typeof fetch
      const v = createEntraVerifier({ audience: AUDIENCE, fetch: fetchFn, now: () => T0 })
      await expect(v.verify(`Bearer ${await mintEntraToken(key, entraClaims())}`)).rejects.toMatchObject({ status: 503 })
    }
  })

  it('haalt de JWKS met redirect: error en zonder credentials op', async () => {
    const key = await createRsaKey('k')
    let init: RequestInit | undefined
    const fetchFn = (async (_url: unknown, i?: RequestInit) => {
      init = i
      return new Response(JSON.stringify({ keys: [key.jwk] }))
    }) as typeof fetch
    const v = createEntraVerifier({ audience: AUDIENCE, fetch: fetchFn, now: () => T0 })
    await v.verify(`Bearer ${await mintEntraToken(key, entraClaims())}`)
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    expect(init?.signal).toBeDefined()
  })
})

// #96: bij een koude start delen gelijktijdige requests de lopende fetch, in plaats van een 503
// te krijgen omdat de eerste de poging al gestart heeft.
describe('createEntraVerifier: gedeelde JWKS-fetch (#96)', () => {
  /** Een fetch die pas antwoordt als de test dat zegt. */
  function gatedJwks(keys: RsaKey[]) {
    const state = { calls: 0, jwks: keys.map((k) => k.jwk), pending: [] as { ok(): void; fail(): void }[] }
    const fetchFn = (() => {
      state.calls++
      return new Promise<Response>((resolve, reject) => {
        state.pending.push({
          ok: () => resolve(new Response(JSON.stringify({ keys: state.jwks }), { status: 200 })),
          fail: () => reject(new TypeError('netwerk')),
        })
      })
    }) as typeof fetch
    return { state, fetch: fetchFn }
  }

  const ticks = () => new Promise((r) => setTimeout(r, 0))
  const status = (r: PromiseSettledResult<unknown>) => (r.status === 'fulfilled' ? 200 : (r.reason as { status: number }).status)

  it('5 gelijktijdige verify-calls bij een koude start: exact 1 fetch, 5 keer succes', async () => {
    const key = await createRsaKey('k')
    const ms = gatedJwks([key])
    const v = createEntraVerifier({ audience: AUDIENCE, fetch: ms.fetch, now: () => T0 })
    const auth = `Bearer ${await mintEntraToken(key, entraClaims())}`
    const calls = Array.from({ length: 5 }, () => v.verify(auth))
    await ticks()
    expect(ms.state.calls).toBe(1)
    ms.state.pending[0].ok()
    expect((await Promise.allSettled(calls)).map(status)).toEqual([200, 200, 200, 200, 200])
    expect(ms.state.calls).toBe(1)
  })

  it('een mislukte gedeelde fetch: 5 keer 503, geen nieuwe fetch binnen 10 s, daarna wel', async () => {
    const key = await createRsaKey('k')
    const ms = gatedJwks([key])
    const clock = { now: T0 }
    const v = createEntraVerifier({ audience: AUDIENCE, fetch: ms.fetch, now: () => clock.now })
    const auth = `Bearer ${await mintEntraToken(key, entraClaims())}`
    const calls = Array.from({ length: 5 }, () => v.verify(auth))
    await ticks()
    ms.state.pending[0].fail()
    expect((await Promise.allSettled(calls)).map(status)).toEqual([503, 503, 503, 503, 503])
    expect(ms.state.calls).toBe(1)

    clock.now = T0 + 9_999
    await expect(v.verify(auth)).rejects.toMatchObject({ status: 503 })
    expect(ms.state.calls).toBe(1)

    clock.now = T0 + 10_000
    const retry = v.verify(auth)
    await ticks()
    expect(ms.state.calls).toBe(2)
    ms.state.pending[1].ok()
    await expect(retry).resolves.toMatchObject({ oid: OID_1 })
  })

  it('gelijktijdige onbekende kids (een geroteerde sleutel): 1 fetch, en allemaal aanvaard', async () => {
    const key = await createRsaKey('k')
    const ms = gatedJwks([key])
    const clock = { now: T0 }
    const v = createEntraVerifier({ audience: AUDIENCE, fetch: ms.fetch, now: () => clock.now })
    const first = v.verify(`Bearer ${await mintEntraToken(key, entraClaims())}`)
    await ticks()
    ms.state.pending[0].ok()
    await first
    expect(ms.state.calls).toBe(1)

    const rotated = await createRsaKey('k-2')
    ms.state.jwks.push(rotated.jwk)
    clock.now = T0 + 6 * 60 * 1000
    const auth = `Bearer ${await mintEntraToken(rotated, entraClaims({}, clock.now))}`
    const calls = Array.from({ length: 5 }, () => v.verify(auth))
    await ticks()
    expect(ms.state.calls).toBe(2)
    ms.state.pending[1].ok()
    expect((await Promise.allSettled(calls)).map(status)).toEqual([200, 200, 200, 200, 200])
    expect(ms.state.calls).toBe(2)
  })

  it('gelijktijdige verzonnen kids: 1 fetch, allemaal 401', async () => {
    const key = await createRsaKey('k')
    const ms = gatedJwks([key])
    const clock = { now: T0 }
    const v = createEntraVerifier({ audience: AUDIENCE, fetch: ms.fetch, now: () => clock.now })
    const first = v.verify(`Bearer ${await mintEntraToken(key, entraClaims())}`)
    await ticks()
    ms.state.pending[0].ok()
    await first

    clock.now = T0 + 6 * 60 * 1000
    const strangers = await Promise.all(['x-1', 'x-2', 'x-3'].map((kid) => createRsaKey(kid)))
    const auths = await Promise.all(strangers.map(async (k) => `Bearer ${await mintEntraToken(k, entraClaims({}, clock.now))}`))
    const calls = auths.map((a) => v.verify(a))
    await ticks()
    expect(ms.state.calls).toBe(2)
    ms.state.pending[1].ok()
    expect((await Promise.allSettled(calls)).map(status)).toEqual([401, 401, 401])
    expect(ms.state.calls).toBe(2)
  })
})

