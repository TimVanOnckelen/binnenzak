#!/usr/bin/env node
// Smoketest na een deploy van de licentie-API (#18, spec licentie-API §8.3).
//
//   node services/license-api/scripts/smoketest.mjs [https://api.binnenzak.be]
//
// Heeft geen geldig Entra-token nodig en raakt dus geen gegevens. Faalt (exit 1) als de live API
// iets anders doet dan de spec vraagt: een andere JWKS dan packages/license/jwks.json, een
// tekensleutel die niet in die JWKS staat (POST /v1/token geeft dan 503 in plaats van 401), een
// verzoek met extra velden dat niet geweigerd wordt, of CORS/caching die te ruim staat.
// Ook het interne endpoint (#20): zonder dienstsleutel nooit 200, met een Origin altijd 403.
// De uitvoer bevat alleen de naam van de mislukte controle, nooit antwoorden van de server.

import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const STANDAARD_URL = 'https://api.binnenzak.be'
const VREEMDE_ORIGIN = 'https://evil.example'

/** Alleen een https-origin zonder pad: zo kan een tikfout de test niet naar een ander pad sturen. */
export function controleerUrl(url) {
  const u = new URL(url)
  if (u.protocol !== 'https:' || u.origin !== url.replace(/\/$/, '')) throw new Error('LICENSE_API_URL moet een https-origin zonder pad zijn.')
  return u.origin
}

async function code(res) {
  try {
    return JSON.parse(await res.text()).code
  } catch {
    return undefined
  }
}

/**
 * Voert de controles uit en geeft de namen van de mislukte controles terug (leeg = geslaagd).
 * `fetchFn` is injecteerbaar zodat de test dezelfde controles tegen de app in het geheugen draait.
 */
export async function smoketest({ baseUrl, fetchFn = fetch, jwksText }) {
  const base = controleerUrl(baseUrl)
  const fouten = []
  const req = (method, path, init = {}) => fetchFn(base + path, { method, redirect: 'error', ...init })
  const check = (naam, ok) => {
    if (!ok) fouten.push(naam)
  }
  const noStore = (res) => res.headers.get('Cache-Control') === 'no-store'
  const geenSter = (res) => res.headers.get('Access-Control-Allow-Origin') !== '*'

  // 1. JWKS byte voor byte gelijk aan de repo.
  const jwks = await req('GET', '/.well-known/jwks.json')
  check('1 jwks status 200', jwks.status === 200)
  check('1 jwks byte voor byte', (await jwks.text()) === jwksText)
  check('1 jwks cache', jwks.headers.get('Cache-Control') === 'public, max-age=3600')

  // 2. Zonder token: 401 (niet 503: dan staat de tekensleutel niet in de JWKS).
  const zonder = await req('POST', '/v1/token')
  check('2 token zonder Authorization geeft 401', zonder.status === 401 && (await code(zonder)) === 'ongeldig-sso-token')
  check('5 no-store op /v1/token', noStore(zonder) && geenSter(zonder))

  // 3. Extra veld: 400.
  const extra = await req('POST', '/v1/token', { headers: { 'Content-Type': 'application/json' }, body: '{"x":1}' })
  check('3 body met extra veld geeft 400', extra.status === 400 && (await code(extra)) === 'ongeldig-verzoek')

  // 4. Onbekende queryparameter zonder token: 400 of 401, nooit 200. Vreemde preflight: 403.
  const seats = await req('GET', '/v1/seats?extra=1')
  check('4 onbekende parameter nooit 200', seats.status === 400 || seats.status === 401)
  check('5 no-store op /v1/seats', noStore(seats) && geenSter(seats))
  await seats.text()
  const pre = await req('OPTIONS', '/v1/token', {
    headers: { Origin: VREEMDE_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' },
  })
  check('4 preflight vreemde origin geeft 403', pre.status === 403 && pre.headers.get('Access-Control-Allow-Origin') === null)
  await pre.text()

  // 5. Ook op een beheer-endpoint geen * en no-store.
  const tenant = await req('GET', '/v1/tenant', { headers: { Origin: VREEMDE_ORIGIN } })
  check('5 geen Allow-Origin voor een vreemde origin', tenant.headers.get('Access-Control-Allow-Origin') === null && noStore(tenant))
  await tenant.text()

  // 6. Het interne endpoint voor de meldingsdienst (#20, ADR-0013): zonder dienstsleutel nooit 200
  // (401, of 503 zolang het secret niet gezet is), met een Origin altijd 403 zonder CORS-headers.
  const intern = await req('GET', '/v1/intern/staffels')
  check('6 intern zonder sleutel geeft 401 of 503', intern.status === 401 || intern.status === 503)
  check('6 no-store op het interne endpoint', noStore(intern) && geenSter(intern))
  await intern.text()
  const internOrigin = await req('GET', '/v1/intern/staffels', { headers: { Origin: VREEMDE_ORIGIN } })
  check('6 intern met Origin geeft 403', internOrigin.status === 403 && internOrigin.headers.get('Access-Control-Allow-Origin') === null)
  await internOrigin.text()
  return fouten
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const baseUrl = process.argv[2] ?? process.env.LICENSE_API_URL ?? STANDAARD_URL
  const jwksText = readFileSync(new URL('../../../packages/license/jwks.json', import.meta.url), 'utf8')
  smoketest({ baseUrl, jwksText }).then(
    (fouten) => {
      for (const f of fouten) console.log(`::error::Smoketest licentie-API: ${f}`)
      if (fouten.length === 0) console.log('Smoketest licentie-API geslaagd.')
      process.exitCode = fouten.length === 0 ? 0 : 1
    },
    (e) => {
      console.log(`::error::Smoketest licentie-API kon niet lopen (${e instanceof Error ? e.name : 'fout'}).`)
      process.exitCode = 1
    },
  )
}
