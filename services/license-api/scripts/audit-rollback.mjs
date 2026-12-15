#!/usr/bin/env node
// Zoekt malware-advisories in de uitvoer van `npm audit --json` (#18, spec licentie-API §8.2).
//
//   npm audit --json > audit.json; node audit-rollback.mjs audit.json
//
// Waarom: bij een rollback blokkeert een gewone critical op een dev-dependency niet (een advisory
// van vandaag mag een rollback bij een incident niet tegenhouden). Malware blokkeert wel, ook op
// een dev-dependency en ongeacht de ernst: dev-dependencies draaien in deze job (npm ci, build) en
// kunnen de bundel vergiftigen die naast LICENSE_SIGNING_JWK, LOG_PEPPER en de databasegegevens
// draait. Een rollback naar code met malware lost geen incident op, hij is er een.
//
// npm audit heeft geen apart veld voor het type advisory. GitHub publiceert malware als
// "Malware in <pakket>" of "Embedded malicious code in <pakket>"; daar zoeken we op. Een
// onleesbaar rapport gooit een fout: wat niet vastgesteld is, geldt niet als veilig.
//
// Dit script wordt door de workflow uit de workflow-commit (main) gekopieerd, niet uit de gekozen
// commit, zodat een oude commit zonder of met een oudere versie van dit script de controle niet
// overslaat.

import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const MALWARE = /\bmalware\b|\bmalicious\b/i

export function malwareAdvisories(rapport) {
  if (!rapport || typeof rapport !== 'object' || rapport.error || typeof rapport.vulnerabilities !== 'object' || rapport.vulnerabilities === null) {
    throw new Error('npm audit gaf geen leesbaar rapport')
  }
  const vondsten = []
  for (const [pakket, v] of Object.entries(rapport.vulnerabilities)) {
    if (!v || !Array.isArray(v.via)) throw new Error('npm audit gaf geen leesbaar rapport')
    for (const via of v.via) {
      // Een string verwijst naar een ander pakket in het rapport; dat komt zelf aan de beurt.
      if (via && typeof via === 'object' && typeof via.title === 'string' && MALWARE.test(via.title)) {
        vondsten.push(`${pakket}: ${via.title}`)
      }
    }
  }
  return [...new Set(vondsten)]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let vondsten
  try {
    vondsten = malwareAdvisories(JSON.parse(readFileSync(process.argv[2], 'utf8')))
  } catch {
    // Geen details van de fout: de uitvoer van npm is niet van ons en hoort niet in de log.
    console.log('::error::Rollback gestopt: het rapport van npm audit is onleesbaar.')
    process.exit(1)
  }
  // Alleen pakketnamen en titels van publieke advisories: geen inhoud of persoonsgegevens.
  for (const v of vondsten) console.log(`::error::Rollback gestopt, malware-advisory: ${v}`)
  if (vondsten.length === 0) console.log('Geen malware-advisories.')
  process.exitCode = vondsten.length === 0 ? 0 : 1
}
