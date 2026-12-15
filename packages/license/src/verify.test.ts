import { beforeAll, describe, expect, it } from 'vitest'
import { verifyLicenseToken, LICENSE_ISSUER, base64urlDecode, base64urlEncode } from './verify'
import { parseJwks, type TrustedJwks } from './jwks'
import { LicenseError, type LicenseErrorCode } from './types'
import { DAY, T0, encodeSegment, generateTestKey, jwksOf, segments, signTestToken, validClaims, type TestKey } from './testkit'

// Spec licentietoken §10.1: een vervalst token wordt geweigerd.

let A: TestKey
let jwks: TrustedJwks
const now = () => (T0 + 3600) * 1000

beforeAll(async () => {
  A = await generateTestKey('bz-test-a')
  jwks = parseJwks(jwksOf(A))
})

async function expectCode(p: Promise<unknown>, code: LicenseErrorCode) {
  const error = await p.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(LicenseError)
  expect((error as LicenseError).code).toBe(code)
}

const verify = (token: string, opts: Partial<Parameters<typeof verifyLicenseToken>[1]> = {}) =>
  verifyLicenseToken(token, { jwks, now, ...opts })

/** Zet een P1363-handtekening (r‖s, 64 bytes) om naar DER, zoals Node `crypto.sign` standaard geeft. */
function p1363ToDer(sig: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0
    while (i < b.length - 1 && b[i] === 0) i++
    let v = b.slice(i)
    if (v[0] & 0x80) v = Uint8Array.of(0, ...v)
    return [0x02, v.length, ...v]
  }
  const body = [...int(sig.slice(0, 32)), ...int(sig.slice(32))]
  return Uint8Array.of(0x30, body.length, ...body)
}

describe('base64url', () => {
  it('codeert en decodeert zonder padding', () => {
    const bytes = Uint8Array.of(0, 1, 2, 250, 251, 252, 253, 254, 255)
    const s = base64urlEncode(bytes)
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(base64urlDecode(s)).toEqual(bytes)
  })
  it('weigert padding, vreemde tekens en een niet-canonieke vorm', () => {
    for (const bad of ['AA==', 'A+B/', 'A', 'AB', 'AB.C', 'AB C']) {
      // 'AB' decodeert tot 1 byte met niet-nul restbits: niet canoniek.
      expect(() => base64urlDecode(bad), bad).toThrow(LicenseError)
    }
    expect(base64urlDecode('AA')).toEqual(Uint8Array.of(0))
  })
})

describe('verifyLicenseToken', () => {
  it('V1: geldige token met bekende kid geeft de claims', async () => {
    const claims = await verify(await signTestToken(validClaims(), A))
    expect(claims).toEqual({
      sub: '00000000-0000-4000-8000-000000000001',
      tid: '00000000-0000-4000-8000-0000000000aa',
      apps: ['gezinsplan'],
      tier: 'tot-25',
      deviceMode: 'personal',
      features: ['m365-opslag'],
      iat: T0,
      exp: T0 + 7 * DAY,
      graceUntil: T0 + 21 * DAY,
    })
  })

  it('V1: een verlopen token is nog geldig (de state beslist, niet de verificatie)', async () => {
    const claims = await verify(await signTestToken(validClaims(), A), { now: () => (T0 + 100 * DAY) * 1000 })
    expect(claims.exp).toBe(T0 + 7 * DAY)
  })

  it('V2: één teken in de payload gewijzigd', async () => {
    const [h, p, s] = segments(await signTestToken(validClaims(), A))
    const tampered = encodeSegment(validClaims({ exp: T0 + 7 * DAY - 1 }))
    expect(tampered).not.toBe(p)
    await expectCode(verify(`${h}.${tampered}.${s}`), 'ongeldige-handtekening')
    // Ook een minimale wijziging van één teken.
    const flipped = p.slice(0, 10) + (p[10] === 'A' ? 'B' : 'A') + p.slice(11)
    await expectCode(verify(`${h}.${flipped}.${s}`), 'ongeldige-handtekening')
  })

  it('V3: handtekening van een andere sleutel met dezelfde kid', async () => {
    const impostor = await generateTestKey('bz-test-a')
    await expectCode(verify(await signTestToken(validClaims(), impostor)), 'ongeldige-handtekening')
  })

  it('V4: alg none met lege handtekening', async () => {
    const token = `${encodeSegment({ alg: 'none', typ: 'JWT', kid: A.kid })}.${encodeSegment(validClaims())}.`
    await expectCode(verify(token), 'ongeldig-formaat')
  })

  it('V5: HS256 met de publieke sleutel als HMAC-geheim', async () => {
    const secret = new TextEncoder().encode(JSON.stringify(A.jwk))
    const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const input = `${encodeSegment({ alg: 'HS256', typ: 'JWT', kid: A.kid })}.${encodeSegment(validClaims())}`
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(input)))
    await expectCode(verify(`${input}.${base64urlEncode(sig)}`), 'ongeldig-formaat')
  })

  it('V5: ook een andere ECDSA-variant (ES384) of een andere typ wordt geweigerd', async () => {
    await expectCode(verify(await signTestToken(validClaims(), A, { alg: 'ES384', typ: 'JWT', kid: A.kid })), 'ongeldig-formaat')
    await expectCode(verify(await signTestToken(validClaims(), A, { alg: 'ES256', typ: 'at+jwt', kid: A.kid })), 'ongeldig-formaat')
    await expectCode(verify(await signTestToken(validClaims(), A, { alg: 'ES256', kid: A.kid })), 'ongeldig-formaat')
  })

  it.each(['jwk', 'jku', 'x5u', 'x5c', 'crit', 'cty'])('V6: header met %s wordt geweigerd', async (field) => {
    const header = { alg: 'ES256', typ: 'JWT', kid: A.kid, [field]: field === 'crit' ? ['exp'] : 'x' }
    await expectCode(verify(await signTestToken(validClaims(), A, header)), 'ongeldig-formaat')
  })

  it('V6: een header die geen object is, of geen JSON', async () => {
    for (const header of ['[]', 'null', '"ES256"', '{"alg":']) {
      await expectCode(verify(await signTestToken(validClaims(), A, header)), 'ongeldig-formaat')
    }
  })

  it('V6: een dubbele sleutel in de header (JSON.parse houdt de laatste) blijft beperkt tot alg/typ/kid', async () => {
    // `__proto__` als eigen sleutel telt als extra veld.
    const raw = `{"alg":"ES256","typ":"JWT","kid":"${A.kid}","__proto__":{"x":1}}`
    await expectCode(verify(await signTestToken(validClaims(), A, raw)), 'ongeldig-formaat')
  })

  it('V7: onbekende kid / geen kid / ongeldige kid', async () => {
    const B = await generateTestKey('bz-test-b')
    await expectCode(verify(await signTestToken(validClaims(), B)), 'onbekende-sleutel')
    await expectCode(verify(await signTestToken(validClaims(), A, { alg: 'ES256', typ: 'JWT' })), 'ongeldig-formaat')
    await expectCode(verify(await signTestToken(validClaims(), A, { alg: 'ES256', typ: 'JWT', kid: '../x y' })), 'ongeldig-formaat')
    await expectCode(verify(await signTestToken(validClaims(), A, { alg: 'ES256', typ: 'JWT', kid: 7 })), 'ongeldig-formaat')
  })

  it('V7: een kid die als eigenschap van Object.prototype bestaat, is onbekend', async () => {
    await expectCode(verify(await signTestToken(validClaims(), A, { alg: 'ES256', typ: 'JWT', kid: 'constructor' })), 'onbekende-sleutel')
  })

  it('V7: met een lege JWKS (zoals nu in jwks.json) is geen enkele token geldig', async () => {
    await expectCode(verify(await signTestToken(validClaims(), A), { jwks: parseJwks({ keys: [] }) }), 'onbekende-sleutel')
  })

  it('V8: DER-handtekening in plaats van 64 bytes', async () => {
    const [h, p, s] = segments(await signTestToken(validClaims(), A))
    const der = p1363ToDer(base64urlDecode(s))
    expect(der.length).toBeGreaterThan(64)
    await expectCode(verify(`${h}.${p}.${base64urlEncode(der)}`), 'ongeldig-formaat')
    // Ook 63 en 65 bytes.
    const sig = base64urlDecode(s)
    await expectCode(verify(`${h}.${p}.${base64urlEncode(sig.slice(0, 63))}`), 'ongeldig-formaat')
    await expectCode(verify(`${h}.${p}.${base64urlEncode(Uint8Array.of(...sig, 0))}`), 'ongeldig-formaat')
  })

  it('V8: een handtekening van 64 nullen', async () => {
    const [h, p] = segments(await signTestToken(validClaims(), A))
    await expectCode(verify(`${h}.${p}.${base64urlEncode(new Uint8Array(64))}`), 'ongeldige-handtekening')
  })

  it('V9: aantal delen, padding, tekenset en lengte', async () => {
    const token = await signTestToken(validClaims(), A)
    const [h, p, s] = segments(token)
    const bad = [
      `${h}.${p}`,
      `${h}.${p}.${s}.${s}`,
      `${h}.${p}.${s}=`,
      `${h}=.${p}.${s}`,
      `${h}.${p}+.${s}`,
      `${h}.${p}.${s} `,
      ` ${token}`,
      `${h}..${s}`,
      '',
      `${h}.${p}.${s}${'A'.repeat(4097 - token.length)}`,
    ]
    for (const t of bad) await expectCode(verify(t), 'ongeldig-formaat')
    // @ts-expect-error: een token die geen string is (bv. uit een kapotte cache)
    await expectCode(verify(null), 'ongeldig-formaat')
  })

  it('V9: een token van meer dan 4096 tekens wordt geweigerd vóór het decoderen', async () => {
    const token = await signTestToken(validClaims({ pad: 'x'.repeat(4000) }), A)
    expect(token.length).toBeGreaterThan(4096)
    await expectCode(verify(token), 'ongeldig-formaat')
  })

  it('V10: payload is geen object of geen JSON', async () => {
    for (const payload of ['[]', 'null', '42', '"tekst"', '{"sub":', 'ÿ']) {
      await expectCode(verify(await signTestToken(payload, A)), 'ongeldig-formaat')
    }
  })

  it('V11: verkeerde iss', async () => {
    await expectCode(verify(await signTestToken(validClaims({ iss: 'https://evil.example' }), A)), 'ongeldige-claims')
    // De issuer is overschrijfbaar voor tests, en dan geldt de standaard niet.
    expect(LICENSE_ISSUER).toBe('https://api.binnenzak.be')
    await expectCode(verify(await signTestToken(validClaims(), A), { issuer: 'https://test.example' }), 'ongeldige-claims')
  })

  it.each([
    ['iss', undefined],
    ['sub', undefined],
    ['sub', ''],
    ['sub', 'x'.repeat(129)],
    ['sub', 5],
    ['tid', undefined],
    ['tid', null],
    ['apps', undefined],
    ['apps', 'gezinsplan'],
    ['apps', ['Gezinsplan']],
    ['apps', [1]],
    ['apps', Array.from({ length: 33 }, (_, i) => `app-${i}`)],
    ['tier', undefined],
    ['tier', 'Tot 25'],
    ['deviceMode', undefined],
    ['deviceMode', 1],
    ['features', undefined],
    ['features', ['m365 opslag']],
    ['features', Array.from({ length: 65 }, (_, i) => `f-${i}`)],
    ['iat', undefined],
    ['iat', '1796860800'],
    ['iat', T0 + 0.5],
    ['iat', -1],
    ['exp', undefined],
    ['exp', Number.MAX_SAFE_INTEGER + 1],
    ['graceUntil', undefined],
  ])('V11: claim %s = %j is ongeldig', async (claim, value) => {
    const claims = validClaims()
    if (value === undefined) delete claims[claim]
    else claims[claim] = value
    await expectCode(verify(await signTestToken(claims, A)), 'ongeldige-claims')
  })

  it('V12: looptijd en gratie', async () => {
    const tooLong = validClaims({ exp: T0 + 7 * DAY + 301, graceUntil: T0 + 7 * DAY + 301 })
    await expectCode(verify(await signTestToken(tooLong, A)), 'ongeldige-claims')
    await expectCode(verify(await signTestToken(validClaims({ graceUntil: T0 + 7 * DAY - 1 }), A)), 'ongeldige-claims')
    await expectCode(verify(await signTestToken(validClaims({ graceUntil: T0 + 21 * DAY + 1 }), A)), 'ongeldige-claims')
    // De grenzen zelf mogen.
    await expect(verify(await signTestToken(validClaims({ exp: T0 + 7 * DAY + 300, graceUntil: T0 + 7 * DAY + 300 }), A))).resolves.toBeTruthy()
    // exp vóór iat (abonnement net afgelopen, spec §5.2) mag.
    await expect(verify(await signTestToken(validClaims({ exp: T0 - DAY, graceUntil: T0 + 13 * DAY }), A))).resolves.toBeTruthy()
  })

  it('V13: iat meer dan 300 s in de toekomst', async () => {
    const at = (s: number) => () => s * 1000
    const token = await signTestToken(validClaims(), A)
    await expectCode(verify(token, { now: at(T0 - 301) }), 'ongeldige-claims')
    await expect(verify(token, { now: at(T0 - 300) })).resolves.toBeTruthy()
  })

  it('V14: onbekende deviceMode geldt als shared (fail closed)', async () => {
    const claims = await verify(await signTestToken(validClaims({ deviceMode: 'kiosk' }), A))
    expect(claims.deviceMode).toBe('shared')
    const shared = await verify(await signTestToken(validClaims({ deviceMode: 'shared' }), A))
    expect(shared.deviceMode).toBe('shared')
  })

  it('V15: onbekende extra claim is geldig maar niet in het resultaat', async () => {
    const claims = await verify(await signTestToken(validClaims({ plan: 'pro', email: 'a@b.be', aud: 'x' }), A))
    expect(Object.keys(claims).sort()).toEqual(['apps', 'deviceMode', 'exp', 'features', 'graceUntil', 'iat', 'sub', 'tid', 'tier'].sort())
    expect(claims).not.toHaveProperty('plan')
    expect(claims).not.toHaveProperty('email')
  })

  it('V15: __proto__ in de payload vervuilt niets', async () => {
    const raw = JSON.stringify(validClaims()).replace(/^\{/, '{"__proto__":{"polluted":true},')
    const claims = await verify(await signTestToken(raw, A))
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(claims)).toBe(Object.prototype)
    expect((claims as unknown as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('V16: expected.sub of expected.tid wijkt af', async () => {
    const token = await signTestToken(validClaims(), A)
    const c = validClaims()
    await expectCode(verify(token, { expected: { sub: 'iemand-anders' } }), 'andere-gebruiker')
    await expectCode(verify(token, { expected: { tid: 'andere-tenant' } }), 'andere-gebruiker')
    await expect(verify(token, { expected: { sub: c.sub as string, tid: c.tid as string } })).resolves.toBeTruthy()
  })

  it('V17: geen enkele boodschap bevat de token, sub of tid', async () => {
    const claims = validClaims()
    const token = await signTestToken(claims, A)
    const [h, p] = segments(token)
    const errors: unknown[] = []
    const attempts: Array<[string, Partial<Parameters<typeof verifyLicenseToken>[1]>]> = [
      [`${h}.${p}`, {}],
      [`${h}.${p}.${base64urlEncode(new Uint8Array(64))}`, {}],
      [await signTestToken(claims, A), { expected: { sub: 'x' } }],
      [await signTestToken({ ...claims, iss: 'x' }, A), {}],
      [await signTestToken(claims, await generateTestKey('bz-onbekend')), {}],
    ]
    for (const [t, o] of attempts) errors.push(await verify(t, o).catch((e: unknown) => e))
    const codes: LicenseErrorCode[] = [
      'ongeldig-formaat', 'onbekende-sleutel', 'ongeldige-handtekening', 'ongeldige-claims',
      'andere-gebruiker', 'netwerk', 'server-weigert', 'server-fout',
    ]
    for (const c of codes) errors.push(new LicenseError(c))
    for (const e of errors) {
      expect(e).toBeInstanceOf(LicenseError)
      const text = `${(e as Error).message} ${String(e)} ${JSON.stringify(e)}`
      for (const secret of [token, h, p, claims.sub as string, claims.tid as string, 'tot-25']) expect(text).not.toContain(secret)
    }
  })
})
