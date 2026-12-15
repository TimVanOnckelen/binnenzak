#!/usr/bin/env node
// Maakt een ES256-sleutelpaar voor de licentietokens (#18, spec licentie-API §7.3, spec
// licentietoken §4.3). Lokaal uitvoeren op de machine van de beheerder, nooit in CI.
//
//   node services/license-api/scripts/sleutel-maken.mjs <kid> <pad-voor-de-privé-jwk>
//
// - stdout: de publieke JWK, om toe te voegen aan packages/license/jwks.json (via een PR);
// - <pad>: de privé-JWK met rechten 0600. Vul ze in als secret LICENSE_SIGNING_JWK van het Edge
//   Script en wis het bestand daarna (zie README, "Sleutelbeheer").
//
// Geen eigen cryptografie: WebCrypto (generateKey ECDSA P-256). Waarom het bestand niet
// overschreven mag worden (flag 'wx'): een tikfout in het pad mag nooit een bestaande sleutel
// vernietigen. Waarom de privésleutel nooit op stdout: stdout belandt makkelijk in een
// terminalgeschiedenis, een log of een plakbord.

import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const KID = /^[A-Za-z0-9._-]{1,64}$/


/** Een nieuw sleutelpaar; de publieke JWK in exact de vorm die parseJwks aanvaardt. */
export async function maakSleutel(kid) {
  if (typeof kid !== 'string' || !KID.test(kid)) throw new Error('Ongeldige kid: alleen A-Z, a-z, 0-9, punt, underscore en streepje, hoogstens 64 tekens.')
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const priv = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return {
    publicJwk: { kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, kid, use: 'sig', alg: 'ES256' },
    privateJwk: { kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, d: priv.d, kid },
  }
}

export async function main(args, out = process.stdout) {
  if (args.length !== 2) {
    console.error('Gebruik: node sleutel-maken.mjs <kid> <pad-voor-de-privé-jwk>')
    return 2
  }
  const [kid, pad] = args
  const { publicJwk, privateJwk } = await maakSleutel(kid)
  writeFileSync(pad, JSON.stringify(privateJwk) + '\n', { mode: 0o600, flag: 'wx' })
  out.write(JSON.stringify(publicJwk, null, 2) + '\n')
  console.error(`Privé-JWK geschreven naar ${pad} (0600). Vul ze in als secret LICENSE_SIGNING_JWK en wis het bestand daarna.`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (e) => {
      // Alleen de boodschap van onze eigen fouten; nooit een object dat sleuteldelen kan bevatten.
      console.error(e instanceof Error ? e.message : 'Onbekende fout')
      process.exitCode = 1
    },
  )
}
