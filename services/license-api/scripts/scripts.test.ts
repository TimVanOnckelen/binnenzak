import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseJwks } from '@binnenzak/license'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { smoketest } from './smoketest.mjs'
// @ts-expect-error .mjs zonder types; alleen in deze test
import { main, maakSleutel } from './sleutel-maken.mjs'
import { createSigner } from '../src/sign'
import { createSigningKey, createTestEnv } from '../src/testkit'

// Spec licentie-API §7.3 (sleutel maken) en §8.3 (smoketest na de deploy).

const BASE = 'https://api.binnenzak.be'

function fetchVia(env: Awaited<ReturnType<typeof createTestEnv>>) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => env.app.handle(new Request(String(input), init), { clientIp: null })) as typeof fetch
}

describe('smoketest.mjs', () => {
  it('slaagt tegen een correct geconfigureerde API', async () => {
    const env = await createTestEnv()
    expect(await smoketest({ baseUrl: BASE, fetchFn: fetchVia(env), jwksText: env.signing.jwksText })).toEqual([])
  })

  it('faalt als de live JWKS verschilt van packages/license/jwks.json', async () => {
    const env = await createTestEnv()
    const other = await createSigningKey('ander')
    expect(await smoketest({ baseUrl: BASE, fetchFn: fetchVia(env), jwksText: other.jwksText })).toContain('1 jwks byte voor byte')
  })

  it('faalt als de tekensleutel niet in de JWKS staat (POST /v1/token geeft 503)', async () => {
    const signing = await createSigningKey('a')
    const other = await createSigningKey('b')
    const env = await createTestEnv({ signing, jwksText: other.jwksText })
    expect(await smoketest({ baseUrl: BASE, fetchFn: fetchVia(env), jwksText: other.jwksText })).toContain('2 token zonder Authorization geeft 401')
  })

  it('faalt als de API extra velden of een vreemde origin zou aanvaarden', async () => {
    const env = await createTestEnv()
    const loose = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await fetchVia(env)(input, init)
      if (init?.method === 'POST' && init.body) return new Response('{"token":"a.b.c"}', { status: 200, headers: { 'Cache-Control': 'no-store' } })
      if (init?.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*' } })
      return res
    }) as typeof fetch
    const fouten = await smoketest({ baseUrl: BASE, fetchFn: loose, jwksText: env.signing.jwksText })
    expect(fouten).toContain('3 body met extra veld geeft 400')
    expect(fouten).toContain('4 preflight vreemde origin geeft 403')
  })

  it('weigert een URL die geen https-origin is', async () => {
    for (const baseUrl of ['http://api.binnenzak.be', 'https://api.binnenzak.be/pad', 'geen-url']) {
      await expect(smoketest({ baseUrl, fetchFn: fetch, jwksText: '' })).rejects.toThrow()
    }
  })
})

describe('sleutel-maken.mjs', () => {
  it('maakt een publieke JWK die parseJwks aanvaardt, en een privé-JWK waarmee de API kan tekenen', async () => {
    const { publicJwk, privateJwk } = await maakSleutel('bz-2027-01')
    const jwksText = JSON.stringify({ keys: [publicJwk] })
    expect(parseJwks(JSON.parse(jwksText)).keys[0].kid).toBe('bz-2027-01')
    expect(publicJwk).not.toHaveProperty('d')
    const signer = await createSigner(JSON.stringify(privateJwk), jwksText)
    expect(signer.kid).toBe('bz-2027-01')
  })

  it('weigert een ongeldige kid', async () => {
    for (const kid of ['', 'met spatie', '../x', 'a'.repeat(65)]) await expect(maakSleutel(kid)).rejects.toThrow()
  })

  it('schrijft de privé-JWK met rechten 0600, nooit naar stdout, en overschrijft geen bestaand bestand', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sleutel-'))
    const pad = join(dir, 'prive.jwk')
    let stdout = ''
    const out = { write: (s: string) => (stdout += s) }
    expect(await main(['bz-2027-02', pad], out)).toBe(0)
    expect(statSync(pad).mode & 0o777).toBe(0o600)
    const priv = JSON.parse(readFileSync(pad, 'utf8'))
    expect(stdout).not.toContain(priv.d)
    expect(JSON.parse(stdout)).toEqual({ kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, kid: 'bz-2027-02', use: 'sig', alg: 'ES256' })

    writeFileSync(join(dir, 'bestaat'), 'oud')
    await expect(main(['bz-2027-03', join(dir, 'bestaat')], out)).rejects.toThrow()
    expect(readFileSync(join(dir, 'bestaat'), 'utf8')).toBe('oud')
  })
})
