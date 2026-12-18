/*
 * ALLEEN VOOR TESTS (#18, spec licentie-API §10). Maakt een volledige API met node:sqlite, een
 * nep-JWKS van Microsoft (RSA-sleutels uit WebCrypto), een ES256-testsleutel en een vaste klok.
 * ESLint verbiedt `**\/testkit` buiten tests; deze module laadt ajv en node:fs.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'
import Ajv2020 from 'ajv/dist/2020'
import { base64urlEncode } from '@binnenzak/license'
import { createApp, type App } from './app'
import { SqlRepository } from './db/repository'
import { createSqliteDriver, type SqliteDriver } from './db/sqlite-node'

export const DAY_MS = 24 * 60 * 60 * 1000
/** 15/03/2027 10:00:00 UTC. */
export const T0 = Date.UTC(2027, 2, 15, 10, 0, 0)
export const AUDIENCE = '11111111-2222-4333-8444-555555555555'
export const TID_A = 'aaaaaaaa-0000-4000-8000-00000000000a'
export const TID_B = 'bbbbbbbb-0000-4000-8000-00000000000b'
export const TID_UNKNOWN = 'cccccccc-0000-4000-8000-00000000000c'
export const OID_1 = '00000000-0000-4000-8000-000000000001'
export const OID_2 = '00000000-0000-4000-8000-000000000002'
export const OID_ADMIN = '00000000-0000-4000-8000-0000000000ad'
export const OID_B = '00000000-0000-4000-8000-0000000000b1'
// Gereserveerde testdomeinen (RFC 6761): de echte origins staan alleen in de configuratie.
export const APP_ORIGIN = 'https://app.binnenzak.test'
export const BASE = 'https://api.binnenzak.be'

// Herkenbare persoonsgegevens die een echt Entra-token bevat (P1). Geen ervan mag ergens belanden.
export const PII = {
  name: 'Jana Peeters-Testpersoon',
  preferred_username: 'jana.peeters@voorbeeld-voorziening.test',
  upn: 'jpeeters@voorbeeld-voorziening.test',
  email: 'jana.peeters.mail@voorbeeld-voorziening.test',
  given_name: 'Jana-Voornaam',
  family_name: 'Peeters-Familienaam',
  unique_name: 'uniek.jpeeters@voorbeeld-voorziening.test',
  ipaddr: '203.0.113.77',
}

const enc = (value: unknown) => base64urlEncode(new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)))

// ---------------------------------------------------------------------------------------------
// Entra (RS256)

export interface RsaKey {
  kid: string
  privateKey: CryptoKey
  jwk: Record<string, unknown>
}

export async function createRsaKey(kid: string, bits = 2048): Promise<RsaKey> {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const pub = await crypto.subtle.exportKey('jwk', pair.publicKey)
  // Zoals Microsoft ze publiceert: met x5c en issuer erbij, die de API moet negeren.
  return { kid, privateKey: pair.privateKey, jwk: { kty: 'RSA', use: 'sig', kid, x5t: kid, n: pub.n, e: pub.e, x5c: ['MIIDBTCCAe2g'], issuer: 'x' } }
}

export function entraClaims(overrides: Record<string, unknown> = {}, nowMs = T0): Record<string, unknown> {
  const now = Math.floor(nowMs / 1000)
  const tid = (overrides.tid as string | undefined) ?? TID_A
  return {
    aud: AUDIENCE,
    iss: `https://login.microsoftonline.com/${tid}/v2.0`,
    iat: now - 60,
    nbf: now - 60,
    exp: now + 3600,
    ver: '2.0',
    tid,
    oid: OID_1,
    scp: 'license.read',
    roles: ['Binnenzak.User'],
    azp: AUDIENCE,
    sub: 'pairwise-subject-niet-gebruiken',
    ...PII,
    ...overrides,
  }
}

export async function mintEntraToken(key: RsaKey, claims: unknown, header: unknown = { typ: 'JWT', alg: 'RS256', kid: key.kid, x5t: key.kid }): Promise<string> {
  const input = `${enc(header)}.${enc(claims)}`
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, new TextEncoder().encode(input))
  return `${input}.${base64urlEncode(new Uint8Array(sig))}`
}

/** Een nep-fetch voor de JWKS van Microsoft, met teller en storingsschakelaar. */
export function microsoftJwks(keys: RsaKey[]) {
  const state = { keys: keys.map((k) => k.jwk), calls: 0, fail: false, urls: [] as string[] }
  const fetchFn = (async (input: RequestInfo | URL) => {
    state.calls++
    state.urls.push(String(input))
    if (state.fail) throw new TypeError('netwerk')
    return new Response(JSON.stringify({ keys: state.keys }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  return { state, fetch: fetchFn }
}

// ---------------------------------------------------------------------------------------------
// Licentiesleutel (ES256)

export interface SigningKey {
  privateJwkText: string
  jwksText: string
  publicJwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string; kid: string; use: 'sig'; alg: 'ES256' }
}

export async function createSigningKey(kid = 'test-2027-01'): Promise<SigningKey> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const priv = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const publicJwk = { kty: 'EC' as const, crv: 'P-256' as const, x: priv.x!, y: priv.y!, kid, use: 'sig' as const, alg: 'ES256' as const }
  return {
    privateJwkText: JSON.stringify({ kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, d: priv.d, kid }),
    jwksText: JSON.stringify({ keys: [publicJwk] }, null, 2) + '\n',
    publicJwk,
  }
}

// ---------------------------------------------------------------------------------------------
// Volledige testomgeving

export interface TestEnvOptions {
  /** Abonnement van tenant A; null = geen. */
  endsOn?: string | null
  startsOn?: string
  status?: 'actief' | 'opgezegd'
  deviceMode?: 'personal' | 'shared'
  /** De apps in het abonnement van tenant A; standaard ['gezinsplan'] (#187). */
  apps?: string[]
  env?: Record<string, string | undefined>
  signing?: SigningKey
  jwksText?: string
}

export interface TestEnv {
  app: App
  repo: SqlRepository
  driver: SqliteDriver
  logs: string[]
  clock: { now: number }
  entraKey: RsaKey
  ms: ReturnType<typeof microsoftJwks>
  signing: SigningKey
  tenantA: string
  tenantB: string
  token(overrides?: Record<string, unknown>): Promise<string>
  adminToken(overrides?: Record<string, unknown>): Promise<string>
  request(method: string, path: string, init?: { token?: string; body?: string; headers?: Record<string, string>; ip?: string }): Promise<Response>
  /** Alle cellen van alle tabellen, als tekst (P1). */
  allCells(): string[]
}

export async function createTestEnv(opts: TestEnvOptions = {}): Promise<TestEnv> {
  const entraKey = await createRsaKey('ms-key-1')
  const ms = microsoftJwks([entraKey])
  const signing = opts.signing ?? (await createSigningKey())
  const driver = createSqliteDriver()
  const repo = new SqlRepository(driver)
  await repo.migrate()
  const tenantA = await repo.createTenant(TID_A, opts.deviceMode ?? 'personal', '2027-01-01')
  const tenantB = await repo.createTenant(TID_B, 'personal', '2027-01-01')
  if (opts.endsOn !== null) {
    const sub = { tier: 'tot-25', apps: opts.apps ?? ['gezinsplan'], features: ['m365-opslag'], startsOn: opts.startsOn ?? '2027-01-01', endsOn: opts.endsOn ?? '2027-12-31', status: opts.status ?? ('actief' as const) }
    await repo.addSubscription(tenantA, sub, 'F-2027-001')
  }
  await repo.addSubscription(tenantB, { tier: 'tot-25', apps: ['gezinsplan'], features: [], startsOn: '2027-01-01', endsOn: '2027-12-31', status: 'actief' })

  const logs: string[] = []
  const clock = { now: T0 }
  const env = {
    ENTRA_AUDIENCE: AUDIENCE,
    ALLOWED_ORIGINS: `${APP_ORIGIN},https://cdn.binnenzak.test`,
    LICENSE_SIGNING_JWK: signing.privateJwkText,
    LOG_PEPPER: base64urlEncode(new Uint8Array(32).fill(7)),
    ...opts.env,
  }
  const app = createApp({ env, repository: repo, fetch: ms.fetch, now: () => clock.now, log: (l) => logs.push(l), licenseJwksText: opts.jwksText ?? signing.jwksText })

  const token = (overrides: Record<string, unknown> = {}) => mintEntraToken(entraKey, entraClaims(overrides, clock.now))
  const adminToken = (overrides: Record<string, unknown> = {}) => token({ oid: OID_ADMIN, roles: ['Binnenzak.Admin'], ...overrides })

  return {
    app,
    repo,
    driver,
    logs,
    clock,
    entraKey,
    ms,
    signing,
    tenantA,
    tenantB,
    token,
    adminToken,
    request(method, path, init = {}) {
      const headers: Record<string, string> = { ...init.headers }
      if (init.token !== undefined) headers.Authorization = `Bearer ${init.token}`
      if (init.body !== undefined && headers['Content-Type'] === undefined) headers['Content-Type'] = 'application/json'
      return app.handle(new Request(BASE + path, { method, headers, body: init.body }), { clientIp: init.ip ?? '198.51.100.10' })
    },
    allCells() {
      const tables = driver.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
      const cells: string[] = []
      for (const { name } of tables) {
        if (!/^[a-z_]+$/.test(name)) throw new Error('tabelnaam')
        for (const row of driver.raw.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[]) {
          for (const v of Object.values(row)) cells.push(String(v))
        }
      }
      return cells
    },
  }
}

// ---------------------------------------------------------------------------------------------
// OpenAPI (S11–S13)

export const OPENAPI_PATH = fileURLToPath(new URL('../openapi.yaml', import.meta.url))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadOpenApi(): any {
  return parseYaml(readFileSync(OPENAPI_PATH, 'utf8'))
}

/** Valideert een antwoord tegen het schema van een operatie en status in openapi.yaml (S13). */
export function responseValidator() {
  const doc = loadOpenApi()
  const ajv = new Ajv2020({ strict: false, allErrors: true })
  ajv.addSchema(doc, 'openapi')
  return (path: string, method: string, status: number, body: unknown) => {
    let response = doc.paths[path][method.toLowerCase()].responses[String(status)]
    if (response.$ref) response = doc.components.responses[response.$ref.split('/').pop()]
    const schema = response.content['application/json'].schema
    const ref = schema.$ref as string
    const validate = ajv.getSchema(`openapi${ref}`)
    if (!validate) throw new Error(`schema ${ref} niet gevonden`)
    const ok = validate(body)
    return { ok: ok as boolean, errors: validate.errors }
  }
}
