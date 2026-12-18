import { describe, expect, it } from 'vitest'
import { LICENSE_ISSUER, base64urlDecode, base64urlEncode, licenseState, parseJwks, verifyLicenseToken } from '@binnenzak/license'
import { DAY, bounds, subscriptionStatus, tokenTerms } from './token'
import { createSigner } from './sign'
import { BUNDEL_APPS } from './bundel'
import { DAY_MS, OID_1, T0, TID_A, createSigningKey, createTestEnv, responseValidator } from './testkit'

// Spec licentie-API §10.4 (L1–L9), spec licentietoken §2 en §4.4, B-15.

const nowSec = Math.floor(T0 / 1000)
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const validate = responseValidator()

async function issue(env: Awaited<ReturnType<typeof createTestEnv>>) {
  const res = await env.request('POST', '/v1/token', { token: await env.token() })
  const body = JSON.parse(await res.text())
  return { res, body }
}

function decode(token: string) {
  const [h, p, s] = token.split('.')
  const dec = (x: string) => JSON.parse(new TextDecoder().decode(base64urlDecode(x)))
  return { header: dec(h), payload: dec(p), sig: base64urlDecode(s) }
}

describe('tokenTerms', () => {
  it('L1: einde ver weg: exp = nu + 7 d, graceUntil = exp + 14 d', () => {
    expect(tokenTerms({ endsOn: '2027-12-31', status: 'actief' }, nowSec)).toEqual({ ok: true, exp: nowSec + 7 * DAY, graceUntil: nowSec + 21 * DAY })
  })

  it('L2: einde over 3 dagen: exp = einde, graceUntil = einde + 14 d', () => {
    const endsOn = iso(T0 + 3 * DAY_MS)
    const { end } = bounds(endsOn)
    expect(tokenTerms({ endsOn, status: 'actief' }, nowSec)).toEqual({ ok: true, exp: end, graceUntil: end + 14 * DAY })
  })

  it('L3: einde 5 dagen geleden: exp = einde, graceUntil = einde + 14 d (meteen in gratie)', () => {
    const endsOn = iso(T0 - 5 * DAY_MS)
    const { end } = bounds(endsOn)
    expect(tokenTerms({ endsOn, status: 'actief' }, nowSec)).toEqual({ ok: true, exp: end, graceUntil: end + 14 * DAY })
  })

  it('L4: 14 dagen + 1 s na het einde: verlopen; 14 dagen − 1 s: nog in gratie', () => {
    const endsOn = '2027-03-01'
    const { end } = bounds(endsOn)
    expect(tokenTerms({ endsOn, status: 'actief' }, end + 14 * DAY + 1)).toEqual({ ok: false })
    expect(tokenTerms({ endsOn, status: 'actief' }, end + 14 * DAY)).toEqual({ ok: false })
    expect(tokenTerms({ endsOn, status: 'actief' }, end + 14 * DAY - 1).ok).toBe(true)
  })

  it('opgezegd: werkt tot het einde, daarna geen gratie', () => {
    const endsOn = iso(T0 + 2 * DAY_MS)
    const { end } = bounds(endsOn)
    expect(tokenTerms({ endsOn, status: 'opgezegd' }, nowSec)).toEqual({ ok: true, exp: end, graceUntil: end + 14 * DAY })
    expect(tokenTerms({ endsOn, status: 'opgezegd' }, end)).toEqual({ ok: false })
  })

  it('het einde is 23:59:59 UTC van ends_on', () => {
    expect(bounds('2027-12-31').end).toBe(Date.UTC(2027, 11, 31, 23, 59, 59) / 1000)
    expect(() => bounds('2027-02-30')).toThrow()
  })

  it('subscriptionStatus', () => {
    const { end } = bounds('2027-03-01')
    expect(subscriptionStatus({ endsOn: '2027-03-01', status: 'actief' }, end - 1)).toBe('actief')
    expect(subscriptionStatus({ endsOn: '2027-03-01', status: 'actief' }, end)).toBe('gratie')
    expect(subscriptionStatus({ endsOn: '2027-03-01', status: 'actief' }, end + 14 * DAY)).toBe('verlopen')
    expect(subscriptionStatus({ endsOn: '2027-03-01', status: 'opgezegd' }, end - 1)).toBe('opgezegd')
    expect(subscriptionStatus({ endsOn: '2027-03-01', status: 'opgezegd' }, end)).toBe('verlopen')
  })
})

describe('POST /v1/token', () => {
  it('L4: verlopen abonnement: 403 licentie-verlopen, seat niet aangeraakt', async () => {
    const endsOn = iso(T0 - 15 * DAY_MS)
    const env = await createTestEnv({ endsOn })
    const { res, body } = await issue(env)
    expect(res.status).toBe(403)
    expect(body).toEqual({ code: 'licentie-verlopen' })
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM seats').get()).toEqual({ n: 0 })
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM audit_log').get()).toEqual({ n: 0 })
  })

  it('L4: een bestaande seat wordt bij een verlopen abonnement niet bijgewerkt', async () => {
    const env = await createTestEnv({ endsOn: '2027-03-20' })
    await issue(env)
    const before = env.driver.raw.prepare('SELECT * FROM seats').get()
    env.clock.now += 30 * DAY_MS
    expect((await issue(env)).body).toEqual({ code: 'licentie-verlopen' })
    expect(env.driver.raw.prepare('SELECT * FROM seats').get()).toEqual(before)
  })

  it('L5: geen abonnement: 403 geen-abonnement', async () => {
    const env = await createTestEnv({ endsOn: null })
    const { res, body } = await issue(env)
    expect(res.status).toBe(403)
    expect(body).toEqual({ code: 'geen-abonnement' })
  })

  it('L5: een abonnement dat pas in de toekomst start, telt niet', async () => {
    const env = await createTestEnv({ startsOn: '2027-06-01', endsOn: '2028-05-31' })
    expect((await issue(env)).body).toEqual({ code: 'geen-abonnement' })
  })

  it('L6: de token slaagt voor verifyLicenseToken van @binnenzak/license (round trip)', async () => {
    const env = await createTestEnv()
    const { res, body } = await issue(env)
    expect(res.status).toBe(200)
    expect(validate('/v1/token', 'POST', 200, body).ok).toBe(true)
    const claims = await verifyLicenseToken(body.token, {
      jwks: parseJwks(JSON.parse(env.signing.jwksText)),
      now: () => env.clock.now,
      expected: { sub: OID_1, tid: TID_A },
    })
    expect(claims).toEqual({
      sub: OID_1,
      tid: TID_A,
      apps: ['gezinsplan'],
      tier: 'tot-25',
      deviceMode: 'personal',
      features: ['m365-opslag'],
      iat: nowSec,
      exp: nowSec + 7 * DAY,
      graceUntil: nowSec + 21 * DAY,
    })
    expect(licenseState(claims, { app: 'gezinsplan', now: () => env.clock.now }).state).toBe('active')
  })

  it('L6: ook een token in gratie slaagt voor de client en geeft state grace', async () => {
    const env = await createTestEnv({ endsOn: iso(T0 - 5 * DAY_MS) })
    const { body } = await issue(env)
    const claims = await verifyLicenseToken(body.token, { jwks: parseJwks(JSON.parse(env.signing.jwksText)), now: () => env.clock.now })
    expect(licenseState(claims, { app: 'gezinsplan', now: () => env.clock.now }).state).toBe('grace')
  })

  it('L7: header precies {alg, typ, kid}, claims precies de tien uit de spec, handtekening 64 bytes', async () => {
    const env = await createTestEnv()
    const { body } = await issue(env)
    const { header, payload, sig } = decode(body.token)
    expect(header).toEqual({ alg: 'ES256', typ: 'JWT', kid: env.signing.publicJwk.kid })
    expect(Object.keys(header)).toEqual(['alg', 'typ', 'kid'])
    expect(Object.keys(payload).sort()).toEqual(['apps', 'deviceMode', 'exp', 'features', 'graceUntil', 'iat', 'iss', 'sub', 'tid', 'tier'].sort())
    expect(payload.iss).toBe(LICENSE_ISSUER)
    expect(sig.length).toBe(64)
  })

  it('L8: deviceMode van de tenant shared geeft de claim shared', async () => {
    const env = await createTestEnv({ deviceMode: 'shared' })
    const { body } = await issue(env)
    expect(decode(body.token).payload.deviceMode).toBe('shared')
  })

  it('L9: tekensleutel waarvan de kid niet in de JWKS staat: 503, niets geschreven', async () => {
    const signing = await createSigningKey('sleutel-a')
    const other = await createSigningKey('sleutel-b')
    const env = await createTestEnv({ signing, jwksText: other.jwksText })
    const { res, body } = await issue(env)
    expect(res.status).toBe(503)
    expect(body).toEqual({ code: 'tijdelijk-niet-beschikbaar' })
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM seats').get()).toEqual({ n: 0 })
    // De beheer-endpoints blijven werken: de beheerder moet de status kunnen zien.
    expect((await env.request('GET', '/v1/tenant', { token: await env.adminToken() })).status).toBe(200)
    expect(env.logs.some((l) => JSON.parse(l).cfg === 'LICENSE_SIGNING_JWK')).toBe(true)
  })

  it('L9: zelfde kid, maar andere x/y: 503', async () => {
    const signing = await createSigningKey('sleutel-a')
    const other = await createSigningKey('sleutel-a')
    const env = await createTestEnv({ signing, jwksText: other.jwksText })
    expect((await issue(env)).res.status).toBe(503)
  })
})

describe('createSigner', () => {
  it('weigert een privé-JWK met onbekende velden, een andere curve of zonder d', async () => {
    const k = await createSigningKey('k')
    const base = JSON.parse(k.privateJwkText)
    const bad = [{ ...base, extra: 1 }, { ...base, crv: 'P-384' }, { ...base, d: undefined }, { ...base, kty: 'RSA' }, [], 'x', null]
    for (const jwk of bad) await expect(createSigner(JSON.stringify(jwk), k.jwksText)).rejects.toMatchObject({ name: 'SignerUnavailable' })
    await expect(createSigner('{niet-json', k.jwksText)).rejects.toMatchObject({ name: 'SignerUnavailable' })
  })

  it('weigert een d die niet bij x/y hoort (proefhandtekening)', async () => {
    const a = await createSigningKey('k')
    const b = await createSigningKey('k')
    const mixed = { ...JSON.parse(a.privateJwkText), d: JSON.parse(b.privateJwkText).d }
    await expect(createSigner(JSON.stringify(mixed), a.jwksText)).rejects.toMatchObject({ name: 'SignerUnavailable' })
  })

  it('een fout citeert nooit de sleutel', async () => {
    const k = await createSigningKey('k')
    const d = JSON.parse(k.privateJwkText).d
    try {
      await createSigner(JSON.stringify({ ...JSON.parse(k.privateJwkText), extra: 1 }), k.jwksText)
    } catch (e) {
      expect(String(e)).not.toContain(d)
      expect(JSON.stringify(e)).not.toContain(d)
    }
  })

  it('de geïmporteerde sleutel is niet exporteerbaar', async () => {
    const k = await createSigningKey('k')
    const signer = await createSigner(k.privateJwkText, k.jwksText)
    // Geen manier om de sleutel op te vragen: alleen kid en sign.
    expect(Object.keys(signer).sort()).toEqual(['kid', 'sign'])
  })

  it('de echte packages/license/jwks.json is (nog) leeg: tekenen geeft dan 503 zoals bedoeld', async () => {
    const real = await import('@binnenzak/license/jwks.json?raw')
    const k = await createSigningKey('k')
    if (JSON.parse(real.default).keys.length === 0) {
      await expect(createSigner(k.privateJwkText, real.default)).rejects.toMatchObject({ name: 'SignerUnavailable' })
    }
  })
})

/*
 * #187, B-60: één bundel. `apps` komt uit `subscriptions.apps` (geen nieuwe kolom, B-41), en de
 * staffel telt per (tenant, gebruiker), ongeacht de app (B-11, B-28, B-29).
 */
describe('de bundel en de staffel over de apps heen (#187)', () => {
  const SERVICE_KEY = base64urlEncode(new Uint8Array(32).fill(9))

  it('BUNDEL_APPS bevat beide apps, in het formaat van de claim', () => {
    expect(BUNDEL_APPS).toEqual(['gezinsplan', 'signaleringsplan'])
    for (const app of BUNDEL_APPS) expect(app).toMatch(/^[a-z0-9-]{1,32}$/)
    expect(Object.isFrozen(BUNDEL_APPS)).toBe(true)
  })

  it('round trip: een abonnement met de bundel geeft een token met beide apps; active in elke app', async () => {
    const env = await createTestEnv({ apps: [...BUNDEL_APPS] })
    const { res, body } = await issue(env)
    expect(res.status).toBe(200)
    const claims = await verifyLicenseToken(body.token, { jwks: parseJwks(JSON.parse(env.signing.jwksText)), now: () => env.clock.now, expected: { sub: OID_1, tid: TID_A } })
    expect(claims.apps).toEqual(['gezinsplan', 'signaleringsplan'])
    for (const app of BUNDEL_APPS) expect(licenseState(claims, { app, now: () => env.clock.now }).state).toBe('active')
  })

  it('round trip: een abonnement met alleen gezinsplan geeft in het Signaleringsplan readonly (app-niet-in-licentie)', async () => {
    const env = await createTestEnv({ apps: ['gezinsplan'] })
    const { body } = await issue(env)
    const claims = await verifyLicenseToken(body.token, { jwks: parseJwks(JSON.parse(env.signing.jwksText)), now: () => env.clock.now })
    expect(licenseState(claims, { app: 'signaleringsplan', now: () => env.clock.now })).toMatchObject({ state: 'readonly', reason: 'app-niet-in-licentie' })
    expect(licenseState(claims, { app: 'gezinsplan', now: () => env.clock.now }).state).toBe('active')
  })

  it('staffel: dezelfde gebruiker via Gezinsplan en via het Signaleringsplan bezet één seat', async () => {
    const env = await createTestEnv({ apps: [...BUNDEL_APPS], env: { MELDINGEN_DIENSTSLEUTEL: SERVICE_KEY } })
    // Het verzoek van beide apps is hetzelfde (createAppLicenseSession in @binnenzak/ui): POST, geen
    // body, geen query, alleen Authorization. Hetzelfde Entra-token (zelfde oid en azp), want beide
    // apps staan op dezelfde origin met dezelfde app-registratie.
    const gezinsplan = await env.request('POST', '/v1/token', { token: await env.token() })
    env.clock.now += 60 * 60 * 1000
    const signaleringsplan = await env.request('POST', '/v1/token', { token: await env.token(), ip: '198.51.100.11' })
    expect([gezinsplan.status, signaleringsplan.status]).toEqual([200, 200])
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM seats WHERE tenant_id = ?').get(env.tenantA)).toEqual({ n: 1 })
    expect(env.driver.raw.prepare("SELECT count(*) AS n FROM audit_log WHERE tenant_id = ? AND action = 'seat-bezet'").get(env.tenantA)).toEqual({ n: 1 })
    const res = await env.request('GET', '/v1/intern/staffels', { token: SERVICE_KEY, ip: '198.51.100.12' })
    expect(res.status).toBe(200)
    const tenants = (JSON.parse(await res.text()) as { tenants: { tenantRef: string; active: number }[] }).tenants
    expect(tenants.find((t) => t.tenantRef === env.tenantA)?.active).toBe(1)
  })

  it.each([
    ['een body met de app', { body: '{"app":"signaleringsplan"}' }, '/v1/token'],
    ['een queryparameter met de app', {}, '/v1/token?app=signaleringsplan'],
  ])('%s wordt geweigerd (400): de API kan niet per app tellen', async (_naam, extra, pad) => {
    const env = await createTestEnv({ apps: [...BUNDEL_APPS] })
    const res = await env.request('POST', pad, { token: await env.token(), ...extra })
    expect(res.status).toBe(400)
    expect(JSON.parse(await res.text())).toEqual({ code: 'ongeldig-verzoek' })
    expect(env.driver.raw.prepare('SELECT count(*) AS n FROM seats').get()).toEqual({ n: 0 })
  })
})

