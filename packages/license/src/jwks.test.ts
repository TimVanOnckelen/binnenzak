import { beforeAll, describe, expect, it } from 'vitest'
import realJwks from '../jwks.json'
import { JwksError, TRUSTED_JWKS, parseJwks } from './jwks'
import { verifyLicenseToken } from './verify'
import { LicenseError } from './types'
import { DAY, T0, generateTestKey, jwksOf, signTestToken, validClaims, type TestKey } from './testkit'

// Spec licentietoken §4 en §10.3: sleutelrotatie is gedocumenteerd en getest.

let A0: TestKey
let R1: TestKey
let R2: TestKey
const now = () => (T0 + DAY) * 1000

beforeAll(async () => {
  ;[A0, R1, R2] = await Promise.all([generateTestKey('bz-2026-01-a'), generateTestKey('bz-2026-12-r'), generateTestKey('bz-2027-12-r')])
})

describe('rotatie', () => {
  it('R1: JWKS {A0, R1}: tokens van A0 en van R1 zijn allebei geldig', async () => {
    const jwks = parseJwks(jwksOf(A0, R1))
    await expect(verifyLicenseToken(await signTestToken(validClaims(), A0), { jwks, now })).resolves.toBeTruthy()
    await expect(verifyLicenseToken(await signTestToken(validClaims(), R1), { jwks, now })).resolves.toBeTruthy()
  })

  it('R2: JWKS {R1, R2} (A0 verwijderd): een token van A0 heeft een onbekende sleutel', async () => {
    const jwks = parseJwks(jwksOf(R1, R2))
    const error = await verifyLicenseToken(await signTestToken(validClaims(), A0), { jwks, now }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(LicenseError)
    expect((error as LicenseError).code).toBe('onbekende-sleutel')
  })

  it('R2: de sleutel wordt op kid gekozen, niet door alle sleutels te proberen', async () => {
    // Een token van R1 met de kid van A0: de handtekening klopt niet met A0, ook al staat R1 in de JWKS.
    const jwks = parseJwks(jwksOf(A0, R1))
    const token = await signTestToken(validClaims(), R1, { alg: 'ES256', typ: 'JWT', kid: A0.kid })
    const error = await verifyLicenseToken(token, { jwks, now }).catch((e: unknown) => e)
    expect((error as LicenseError).code).toBe('ongeldige-handtekening')
  })
})

describe('parseJwks', () => {
  it('R4: het echte jwks.json: alleen EC P-256, ES256, sig, geldige en unieke kid, geen d', () => {
    expect(() => parseJwks(realJwks)).not.toThrow()
    const kids = new Set<string>()
    for (const key of realJwks.keys as Array<Record<string, unknown>>) {
      expect(key).not.toHaveProperty('d')
      expect(Object.keys(key).sort()).toEqual(['alg', 'crv', 'kid', 'kty', 'use', 'x', 'y'])
      expect(key).toMatchObject({ kty: 'EC', crv: 'P-256', alg: 'ES256', use: 'sig' })
      expect(key.kid).toMatch(/^[A-Za-z0-9._-]{1,64}$/)
      expect(kids.has(key.kid as string)).toBe(false)
      kids.add(key.kid as string)
    }
    expect(TRUSTED_JWKS.keys.map((k) => k.kid)).toEqual([...kids])
  })

  it('R4: het echte jwks.json heeft nooit een privédeel, ook niet onder een andere naam', () => {
    const text = JSON.stringify(realJwks)
    for (const field of ['"d"', '"p"', '"q"', '"dp"', '"dq"', '"qi"', 'PRIVATE KEY']) expect(text).not.toContain(field)
  })

  it('R5: een JWKS met een privésleutel (d) faalt', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const priv = await crypto.subtle.exportKey('jwk', pair.privateKey)
    const key = { kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, d: priv.d, kid: 'lek', use: 'sig', alg: 'ES256' }
    expect(() => parseJwks({ keys: [key] })).toThrow(JwksError)
    expect(() => parseJwks({ keys: [key] })).toThrow(expect.objectContaining({ code: 'privesleutel' }))
    // En de boodschap bevat het privédeel niet.
    try {
      parseJwks({ keys: [key] })
    } catch (e) {
      expect(String((e as Error).message)).not.toContain(priv.d!)
    }
  })

  it('R5: een dubbele kid faalt', () => {
    expect(() => parseJwks({ keys: [A0.jwk, { ...R1.jwk, kid: A0.kid }] })).toThrow(expect.objectContaining({ code: 'dubbele-kid' }))
  })

  it.each([
    ['geen object', null],
    ['een array', []],
    ['geen keys', {}],
    ['keys geen array', { keys: {} }],
    ['een extra veld bovenaan', { keys: [], jku: 'https://x' }],
  ])('R5: %s faalt', (_, value) => {
    expect(() => parseJwks(value)).toThrow(JwksError)
  })

  it.each([
    ['kty', 'RSA'],
    ['crv', 'P-384'],
    ['alg', 'ES384'],
    ['alg', undefined],
    ['use', 'enc'],
    ['use', undefined],
    ['kid', 'met spatie'],
    ['kid', undefined],
    ['x', 'AAAA'],
    ['y', undefined],
    ['key_ops', ['sign']],
    ['x5c', ['MII']],
  ])('R5: sleutel met %s = %j faalt', (field, value) => {
    const key: Record<string, unknown> = { ...A0.jwk }
    if (value === undefined) delete key[field]
    else key[field] = value
    expect(() => parseJwks({ keys: [key] })).toThrow(JwksError)
  })

  it('geeft een bevroren kopie terug', () => {
    const jwks = parseJwks(jwksOf(A0))
    expect(Object.isFrozen(jwks.keys)).toBe(true)
    expect(Object.isFrozen(jwks.keys[0])).toBe(true)
  })

  it('weigert een JWKS die niet via parseJwks kwam', async () => {
    const fake = jwksOf(A0) as unknown as Parameters<typeof verifyLicenseToken>[1]['jwks']
    const error = await verifyLicenseToken(await signTestToken(validClaims(), A0), { jwks: fake, now }).catch((e: unknown) => e)
    expect((error as LicenseError).code).toBe('onbekende-sleutel')
  })
})
