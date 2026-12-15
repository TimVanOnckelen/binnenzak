#!/usr/bin/env node
// Controleert de gebouwde bundel van de licentie-API vóór een upload (#18, spec licentie-API §7.4).
//
//   node services/license-api/scripts/controleer-bundel.mjs [pad-naar-bundel]
//
// - De API spreekt alleen login.microsoftonline.com (JWKS) en zichzelf aan (de issuer). Elk ander
//   domein in de bundel is een vondst: een dependency met telemetrie, een CDN-import, ... (ADR-0001,
//   ADR-0010). De database staat niet in de bundel: die komt uit een secret.
// - Geen `eval` of `new Function`: onbekend of Edge Scripting dat toelaat (spec open vraag 6), en
//   we willen geen gegenereerde code in het controlevlak.
// - Geen `node:`-import: de Edge-runtime heeft die niet, en node:sqlite hoort alleen in de tests.
// De privacy-guard van de repo scant de bron (services/ zit erin); dit scant de bundel, met de
// code van de dependencies erbij.

import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const TOEGELATEN = new Set(['api.binnenzak.be', 'login.microsoftonline.com'])

export function controleerBundel(tekst) {
  const fouten = []
  for (const m of tekst.matchAll(/(?:https?|wss?):\/\/([^\s/"'`)\\]+)/gi)) {
    const host = m[1].toLowerCase()
    if (!TOEGELATEN.has(host)) fouten.push(`domein ${host}`)
  }
  if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(tekst)) fouten.push('eval of new Function')
  if (/\bfrom\s*["']node:|\bimport\s*\(\s*["']node:|\brequire\s*\(/.test(tekst)) fouten.push('node-import of require')
  return [...new Set(fouten)]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pad = process.argv[2] ?? new URL('../dist/license-api.mjs', import.meta.url)
  const fouten = controleerBundel(readFileSync(pad, 'utf8'))
  for (const f of fouten) console.log(`::error::Bundel licentie-API: ${f}`)
  if (fouten.length === 0) console.log('Bundel licentie-API: alleen toegelaten domeinen, geen eval, geen node-imports.')
  process.exitCode = fouten.length === 0 ? 0 : 1
}
