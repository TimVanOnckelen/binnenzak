#!/usr/bin/env node
// Maakt dist/sw.js na de build (#108, ADR-0017, shell.md §7.2).
//
//   node scripts/maak-sw.mjs dist
//
// Leest het sjabloon apps/shell/sw/sw.js, vult de precache-lijst (alle eigen bestanden in dist/,
// zonder .map en zonder sw.js zelf) en een build-ID in, en schrijft dist/sw.js.
//
// Waarom een build-ID over de inhoud en geen tijdstip: de cachenaam moet veranderen zodra één
// bestand verandert (anders blijft een oude cache staan), en de build moet reproduceerbaar blijven
// (ADR-0009: twee builds van dezelfde commit zijn byte voor byte gelijk).
//
// Exitcodes: 0 = geschreven, 2 = configuratiefout (geen dist, ontbrekende index.html, vreemde naam).
// Bewust zonder dependencies, net als de privacy-guard. SHA-256 via WebCrypto (geen eigen crypto).

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
export const SJABLOON_PAD = join(SCRIPT_DIR, '..', 'apps', 'shell', 'sw', 'sw.js')
export const CACHE_PREFIX = 'binnenzak-shell-'

export class ConfigFout extends Error {}

// Alleen tekens die Vite zelf gebruikt. Een ander teken (aanhalingsteken, spatie, backslash) zou
// de lijst in sw.js kunnen breken of een pad anders laten lezen dan bedoeld; dan liever geen worker.
const VEILIG_PAD = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/
// Pagina's die er moeten zijn: zonder een van beide is de build onvolledig (shell.md §1.1).
const VERPLICHT = ['index.html', 'gezinsplan/index.html']

function bestanden(dist) {
  const uit = []
  const loop = (dir) => {
    for (const naam of readdirSync(dir).sort()) {
      // Verborgen bestanden (.DS_Store, …) horen niet bij de app.
      if (naam.startsWith('.')) continue
      const volledig = join(dir, naam)
      const st = statSync(volledig)
      if (st.isDirectory()) loop(volledig)
      else if (st.isFile()) uit.push(relative(dist, volledig).split(sep).join('/'))
    }
  }
  loop(dist)
  return uit
}

/**
 * De precache-lijst: absolute paden, gesorteerd. Elke `<map>/index.html` komt er ook in als
 * `<map>/` (de canonieke URL, shell.md §1.1). Geen .map (bronkaarten horen niet in de cache van de
 * gebruiker) en niet sw.js zelf (de browser haalt de worker altijd zelf op).
 */
export function precacheLijst(dist) {
  let lijst
  try {
    lijst = bestanden(dist)
  } catch (e) {
    throw new ConfigFout(`kan ${dist} niet lezen (${e?.name ?? 'Error'})`)
  }
  for (const v of VERPLICHT) if (!lijst.includes(v)) throw new ConfigFout(`${v} ontbreekt in ${dist}: draai eerst de volledige build`)
  const paden = new Set()
  for (const rel of lijst) {
    if (rel === 'sw.js' || rel.endsWith('.map')) continue
    if (!VEILIG_PAD.test(rel) || rel.split('/').includes('..')) throw new ConfigFout(`onverwachte bestandsnaam in dist: ${JSON.stringify(rel)}`)
    paden.add(`/${rel}`)
    if (rel === 'index.html') paden.add('/')
    else if (rel.endsWith('/index.html')) paden.add(`/${rel.slice(0, -'index.html'.length)}`)
  }
  return [...paden].sort()
}

async function sha256Hex(bytes) {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * SHA-256 over de gesorteerde lijst "pad SHA-256-van-het-bestand", één per regel. Een pad als `/`
 * of `/gezinsplan/` heeft geen eigen bestand; het telt via zijn index.html.
 */
export async function buildId(dist, lijst) {
  const regels = []
  for (const pad of lijst) {
    if (pad.endsWith('/')) continue
    regels.push(`${pad} ${await sha256Hex(readFileSync(join(dist, ...pad.slice(1).split('/'))))}`)
  }
  return sha256Hex(new TextEncoder().encode(regels.sort().join('\n')))
}

/** Schrijft dist/sw.js. Geeft de lijst en het build-ID terug (voor de tests en de log). */
export async function maakSw(dist, sjabloonPad = SJABLOON_PAD) {
  const lijst = precacheLijst(dist)
  const id = await buildId(dist, lijst)
  let sjabloon
  try {
    sjabloon = readFileSync(sjabloonPad, 'utf8')
  } catch (e) {
    throw new ConfigFout(`kan het sjabloon niet lezen (${e?.name ?? 'Error'})`)
  }
  // Precies één keer elk: anders klopt het sjabloon niet met dit script.
  for (const p of ['__PRECACHE__', '__BUILD_ID__']) {
    if (sjabloon.split(p).length !== 2) throw new ConfigFout(`het sjabloon moet ${p} precies één keer bevatten`)
  }
  // JSON.stringify: de waarden komen als letterlijke JavaScript-waarden in de worker, nooit als code.
  // Een functie als vervanging, zodat een `$` in een waarde niet als vervangpatroon telt.
  const sw = sjabloon.replace('__PRECACHE__', () => JSON.stringify(lijst)).replace('__BUILD_ID__', () => JSON.stringify(id))
  writeFileSync(join(dist, 'sw.js'), sw)
  return { lijst, id }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  try {
    if (args.length !== 1 || args[0].startsWith('--')) throw new ConfigFout('gebruik: node scripts/maak-sw.mjs dist')
    const { lijst, id } = await maakSw(args[0])
    console.log(`maak-sw: ${args[0]}/sw.js geschreven, ${lijst.length} paden in de precache, cache ${CACHE_PREFIX}${id.slice(0, 12)}…`)
  } catch (e) {
    console.error(e instanceof ConfigFout ? `maak-sw: configuratiefout: ${e.message}` : `maak-sw: onverwachte fout (${e?.name ?? 'Error'})`)
    process.exitCode = 2
  }
}
