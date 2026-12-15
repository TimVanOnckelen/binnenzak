/*
 * ALLEEN VOOR TESTS (spec licentietoken §10). Maakt sleutels en tekent tokens met WebCrypto,
 * zoals de API van #18 dat moet doen. Wordt niet geëxporteerd uit index.ts, en ESLint verbiedt
 * `**\/testkit` buiten tests.
 */
import { base64urlEncode } from './encoding'

export const DAY = 24 * 60 * 60
/** Een vast tijdstip: 10/12/2026 00:00:00 UTC, in seconden. */
export const T0 = 1_796_860_800

export interface TestKey {
  kid: string
  privateKey: CryptoKey
  /** De publieke JWK zoals ze in jwks.json staat. */
  jwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string; kid: string; use: 'sig'; alg: 'ES256' }
}

export async function generateTestKey(kid: string): Promise<TestKey> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pub = await crypto.subtle.exportKey('jwk', pair.publicKey)
  return {
    kid,
    privateKey: pair.privateKey,
    jwk: { kty: 'EC', crv: 'P-256', x: pub.x!, y: pub.y!, kid, use: 'sig', alg: 'ES256' },
  }
}

export const jwksOf = (...keys: TestKey[]) => ({ keys: keys.map((k) => k.jwk) })

const enc = (value: unknown) => base64urlEncode(new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)))

export function validClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: 'https://api.binnenzak.be',
    sub: '00000000-0000-4000-8000-000000000001',
    tid: '00000000-0000-4000-8000-0000000000aa',
    apps: ['gezinsplan'],
    tier: 'tot-25',
    deviceMode: 'personal',
    features: ['m365-opslag'],
    iat: T0,
    exp: T0 + 7 * DAY,
    graceUntil: T0 + 21 * DAY,
    ...overrides,
  }
}

/**
 * Tekent een token. `header` vervangt de standaardheader volledig als hij meegegeven wordt (om
 * foute headers te testen); `payload` mag ook een ruwe string zijn (geen JSON, een array, ...).
 */
export async function signTestToken(
  payload: unknown,
  key: TestKey,
  header: unknown = { alg: 'ES256', typ: 'JWT', kid: key.kid },
): Promise<string> {
  const input = `${enc(header)}.${enc(payload)}`
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, new TextEncoder().encode(input))
  return `${input}.${base64urlEncode(new Uint8Array(sig))}`
}

export const segments = (token: string) => token.split('.') as [string, string, string]
export const encodeSegment = enc

/** Een StorageLike in het geheugen, met een schakelaar om schrijven te laten mislukken. */
export function memoryStorage(opts: { failWrites?: boolean; failReads?: boolean } = {}) {
  const map = new Map<string, string>()
  return {
    map,
    getItem(k: string) {
      if (opts.failReads) throw new Error('SecurityError')
      return map.has(k) ? map.get(k)! : null
    },
    setItem(k: string, v: string) {
      if (opts.failWrites) throw new Error('QuotaExceededError')
      map.set(k, v)
    },
    removeItem(k: string) {
      map.delete(k)
    },
  }
}
