#!/usr/bin/env node
// Security-headers van de app (#2, ADR-0001, architectuur §8.1).
//
// hosting/security-headers.json is de enige bron. Dit module laadt en valideert dat bestand
// voor vite preview (vite.config.ts), de tests en de controle na de deploy:
//
//   node scripts/security-headers.mjs --controleer https://app.binnenzak.be [--pad /assets/x.js]...
//   node scripts/security-headers.mjs --build dist/index.html
//
// vergelijkt de headers die de live site echt stuurt met het bestand. Bunny zet ze via Edge
// Rules die een mens manueel aanmaakt (docs/hosting/bunny.md); zonder deze controle zou een
// vergeten of verkeerd overgetypte regel onopgemerkt blijven.
//
// Exitcodes: 0 = alles gelijk, 1 = afwijking(en), 2 = configuratiefout of onverwachte fout.
//
// Bewust zonder dependencies, net als de privacy-guard.

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
export const HEADERS_PAD = join(SCRIPT_DIR, '..', 'hosting', 'security-headers.json')

export class ConfigFout extends Error {}

// RFC 9110 token: geen spaties, geen dubbele punt. Strenger dan nodig mag.
const HEADERNAAM = /^[A-Za-z0-9-]+$/
// Een waarde komt letterlijk in een HTTP-header (en manueel in het dashboard van Bunny).
// Een regeleinde of ander controleteken zou een extra header kunnen injecteren.
// eslint-disable-next-line no-control-regex
const CONTROLETEKEN = /[\u0000-\u001f\u007f]/
// Patronen: exact pad, of een prefix met één * op het einde, of * alleen (vangregel).
// Bewust geen volledige glob: de Edge Rules van Bunny moeten er één-op-één mee overeenkomen.
const PATROON = /^(?:\*|\/[A-Za-z0-9._~\-/]*\*?)$/

const TOPSLEUTELS = new Set(['$comment', 'headers', 'cache'])

function geldigeWaarde(waarde, waar) {
  if (typeof waarde !== 'string' || waarde.trim() === '') throw new ConfigFout(`${waar}: lege of ongeldige waarde`)
  if (CONTROLETEKEN.test(waarde)) throw new ConfigFout(`${waar}: controleteken of regeleinde in de waarde`)
  return waarde
}

/**
 * Valideert de inhoud van security-headers.json. Gooit ConfigFout bij elke afwijking:
 * wat we niet kunnen beoordelen, laten we niet door.
 */
export function valideerSecurityHeaders(json) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new ConfigFout('verwacht een object')
  for (const sleutel of Object.keys(json)) {
    if (!TOPSLEUTELS.has(sleutel)) throw new ConfigFout(`onbekende sleutel "${sleutel}"`)
  }
  const { headers, cache } = json
  if (headers === null || typeof headers !== 'object' || Array.isArray(headers)) throw new ConfigFout('"headers" ontbreekt')
  const namen = Object.keys(headers)
  if (namen.length === 0) throw new ConfigFout('"headers" is leeg')
  const gezien = new Set()
  for (const naam of namen) {
    if (!HEADERNAAM.test(naam)) throw new ConfigFout(`ongeldige headernaam "${naam}"`)
    const klein = naam.toLowerCase()
    if (gezien.has(klein)) throw new ConfigFout(`header "${naam}" staat er twee keer in`)
    // Cache-Control hangt af van het pad en staat daarom alleen in "cache".
    if (klein === 'cache-control') throw new ConfigFout('Cache-Control hoort in "cache", niet in "headers"')
    gezien.add(klein)
    geldigeWaarde(headers[naam], `header ${naam}`)
  }

  // "cache" is optioneel: zonder cacheregels stelt de Pull Zone zelf een korte cachetijd in (docs/hosting/bunny.md §5).
  if (cache === undefined) return { headers: { ...headers }, cache: [] }
  if (!Array.isArray(cache) || cache.length === 0) throw new ConfigFout('"cache" is leeg: laat de sleutel weg als er geen cacheregels zijn')
  cache.forEach((regel, i) => {
    if (regel === null || typeof regel !== 'object') throw new ConfigFout(`cache[${i}]: verwacht een object`)
    const sleutels = Object.keys(regel).sort().join(',')
    if (sleutels !== 'cacheControl,patroon') throw new ConfigFout(`cache[${i}]: verwacht precies "patroon" en "cacheControl"`)
    if (typeof regel.patroon !== 'string' || !PATROON.test(regel.patroon)) throw new ConfigFout(`cache[${i}]: ongeldig patroon`)
    geldigeWaarde(regel.cacheControl, `cache[${i}]`)
  })
  // Zonder vangregel zou een bestand zonder regel de standaardcache van de CDN krijgen,
  // en die kennen we niet.
  if (cache.at(-1).patroon !== '*') throw new ConfigFout('de laatste cacheregel moet het patroon "*" hebben')

  return { headers: { ...headers }, cache: cache.map((r) => ({ patroon: r.patroon, cacheControl: r.cacheControl })) }
}

export function laadSecurityHeaders(pad = HEADERS_PAD) {
  let json
  try {
    json = JSON.parse(readFileSync(pad, 'utf8'))
  } catch (e) {
    throw new ConfigFout(`kan ${pad} niet lezen (${e?.name ?? 'Error'})`)
  }
  return valideerSecurityHeaders(json)
}

/** CSP-string → Map van directive (kleine letters) naar de lijst bronnen. */
export function parseCsp(policy) {
  const map = new Map()
  for (const deel of policy.split(';')) {
    const [naam, ...bronnen] = deel.trim().split(/\s+/).filter(Boolean)
    if (!naam) continue
    const directive = naam.toLowerCase()
    // De browser gebruikt alleen de eerste; een tweede is bijna altijd een vergissing die
    // de policy stil anders maakt dan ze leest.
    if (map.has(directive)) throw new ConfigFout(`CSP-directive ${directive} staat er twee keer in`)
    map.set(directive, bronnen)
  }
  return map
}

// Directives die een browser in een <meta>-CSP negeert (CSP Level 3, "delivery via meta").
// frame-ancestors blijft dus alleen in de header (en X-Frame-Options) bestaan.
const NIET_IN_META = new Set(['frame-ancestors', 'report-uri', 'report-to', 'sandbox'])
// Tekens die in een HTML-attribuut iets anders betekenen. De CSP heeft ze nooit nodig; zitten
// ze erin, dan klopt er iets niet, en escapen zou dat alleen verbergen.
const HTML_TEKENS = /["<>&]/

/**
 * De CSP voor de meta-tag in de build: de policy van de header zonder de directives die in
 * een meta-tag niet werken.
 *
 * Waarom een tweede laag (#2, review): de header komt uit Edge Rules die een mens manueel
 * aanmaakt. Ontbreekt een regel (eerste livegang, tikfout, gewiste regel), dan draait productie
 * anders zonder connect-src en kan inhoud naar eender welk domein vertrekken (ADR-0001,
 * architectuur §8.1). Met dezelfde policy ook in de HTML blijft die garantie overeind. De
 * browser past beide toe; omdat ze gelijk zijn, verandert er niets als beide er zijn.
 */
export function metaCsp(policy) {
  if (typeof policy !== 'string' || CONTROLETEKEN.test(policy) || HTML_TEKENS.test(policy)) {
    throw new ConfigFout('CSP voor de meta-tag bevat een ongeldig teken')
  }
  const csp = parseCsp(policy)
  const delen = []
  for (const [directive, bronnen] of csp) {
    if (!NIET_IN_META.has(directive)) delen.push([directive, ...bronnen].join(' '))
  }
  // Zonder expliciete connect-src beschermt de meta-tag net tegen het lek dat ze moet tegenhouden niet.
  if (!csp.has('connect-src')) throw new ConfigFout('CSP voor de meta-tag heeft geen connect-src')
  return delen.join('; ')
}

const ENTITEITEN = { '&#39;': "'", '&#x27;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>', '&amp;': '&' }
const decodeer = (s) => s.replace(/&(?:#39|#x27|quot|lt|gt|amp);/g, (e) => ENTITEITEN[e])

/**
 * Controleert de gebouwde index.html: de volledige meta-CSP staat erin, gelijk aan metaCsp(policy),
 * en vóór het eerste <script> (een script dat eerder komt, draait zonder die policy).
 * Geeft een lijst met afwijkingen. Bewust een eenvoudige scan van de output van Vite, geen
 * HTML-parser: het bestand is onze eigen build.
 */
export function controleerMetaCsp(html, policy) {
  const verwacht = normaliseer(metaCsp(policy))
  const fouten = []
  const eersteScript = html.search(/<script\b/i)
  const re = /<meta\s+http-equiv=["']?Content-Security-Policy["']?\s+content="([^"]*)"/gi
  let gevonden = -1
  for (const m of html.matchAll(re)) {
    if (normaliseer(decodeer(m[1])) === verwacht) {
      gevonden = m.index
      break
    }
  }
  if (gevonden < 0) fouten.push('de volledige meta-CSP ontbreekt in index.html of wijkt af van hosting/security-headers.json')
  else if (eersteScript >= 0 && gevonden > eersteScript) fouten.push('de meta-CSP staat na het eerste <script>')
  return fouten
}

/** De Cache-Control voor een pad: de eerste regel waarvan het patroon past. */
export function cacheControlVoor(pad, cache) {
  const zuiver = pad.split(/[?#]/)[0]
  for (const { patroon, cacheControl } of cache) {
    if (patroon === '*') return cacheControl
    if (patroon.endsWith('*') ? zuiver.startsWith(patroon.slice(0, -1)) : zuiver === patroon) return cacheControl
  }
  return undefined
}

const normaliseer = (s) => s.trim().replace(/\s+/g, ' ')

/**
 * Vergelijkt de verwachte headers met een Headers-object. Geeft een lijst met afwijkingen.
 * Bewust zonder de ontvangen waarde: die kan lang zijn, en de verwachte staat in de repo.
 */
export function vergelijkHeaders(verwacht, ontvangen) {
  const afwijkingen = []
  for (const [naam, waarde] of Object.entries(verwacht)) {
    const echt = ontvangen.get(naam)
    if (echt === null) afwijkingen.push(`${naam}: ontbreekt`)
    else if (normaliseer(echt) !== normaliseer(waarde)) afwijkingen.push(`${naam}: wijkt af van hosting/security-headers.json`)
  }
  return afwijkingen
}

/**
 * Haalt elk pad op bij de live site en vergelijkt headers en Cache-Control.
 * Volgt geen redirects: een redirect naar een andere host zou anders de headers van die
 * host controleren.
 */
export async function controleerLive(basis, { config = laadSecurityHeaders(), paden = ['/', '/index.html'], fetch: f = fetch } = {}) {
  let url
  try {
    url = new URL(basis)
  } catch {
    throw new ConfigFout('ongeldig adres')
  }
  if (url.protocol !== 'https:') throw new ConfigFout('alleen https-adressen')
  const fouten = []
  for (const pad of paden) {
    if (!pad.startsWith('/')) throw new ConfigFout(`pad moet met / beginnen: ${pad}`)
    const res = await f(new URL(pad, url).href, { method: 'GET', redirect: 'manual', cache: 'no-store' })
    if (res.status !== 200) {
      fouten.push(`${pad} gaf status ${res.status}`)
      continue
    }
    const afwijkingen = vergelijkHeaders(config.headers, res.headers)
    for (const a of afwijkingen) fouten.push(`${pad} ${a}`)
    if (afwijkingen.length) {
      // Diagnose: alleen headernamen plus de server- en cachestatus, geen andere waarden.
      const namen = [...res.headers.keys()].sort().join(', ')
      const info = ['server', 'cdn-cache', 'cdn-pullzone', 'cdn-requestcountrycode'].map((h) => `${h}=${res.headers.get(h) ?? '-'}`).join(' ')
      fouten.push(`${pad} ontvangen headers: ${namen} (${info})`)
    }
    if (config.cache.length) {
      const cc = res.headers.get('cache-control')
      const verwachtCc = cacheControlVoor(pad, config.cache)
      if (cc === null || normaliseer(cc) !== normaliseer(verwachtCc)) fouten.push(`${pad} Cache-Control: verwacht "${verwachtCc}"`)
    }
    // Het antwoord niet lezen: we hebben alleen de headers nodig.
    await res.body?.cancel()
  }
  return fouten
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const b = args.indexOf('--build')
  if (b >= 0) {
    // Vóór de upload: de build moet de meta-CSP als tweede laag hebben (zie metaCsp).
    try {
      const pad = args[b + 1]
      if (!pad) throw new ConfigFout('gebruik: --build dist/index.html')
      let html
      try {
        html = readFileSync(pad, 'utf8')
      } catch (e) {
        throw new ConfigFout(`kan ${pad} niet lezen (${e?.name ?? 'Error'})`)
      }
      const fouten = controleerMetaCsp(html, laadSecurityHeaders().headers['Content-Security-Policy'] ?? '')
      if (fouten.length) {
        for (const f of fouten) console.error(`security-headers: ${f}`)
        process.exitCode = 1
      } else {
        console.log('security-headers: de build heeft de volledige meta-CSP vóór het eerste script.')
      }
    } catch (e) {
      console.error(e instanceof ConfigFout ? `security-headers: configuratiefout: ${e.message}` : `security-headers: onverwachte fout (${e?.name ?? 'Error'})`)
      process.exitCode = 2
    }
    process.exit()
  }
  const i = args.indexOf('--controleer')
  const basis = i >= 0 ? args[i + 1] : undefined
  const paden = []
  args.forEach((a, j) => {
    if (a === '--pad' && args[j + 1]) paden.push(args[j + 1])
  })
  if (!basis) {
    console.error('gebruik: node scripts/security-headers.mjs --controleer https://host [--pad /pad]...')
    process.exit(2)
  }
  try {
    const fouten = await controleerLive(basis, { paden: ['/', '/index.html', ...paden] })
    if (fouten.length) {
      for (const f of fouten) console.error(`security-headers: ${f}`)
      console.error('security-headers: de live headers wijken af van hosting/security-headers.json. Pas de Edge Rules aan volgens docs/hosting/bunny.md.')
      process.exitCode = 1
    } else {
      console.log(`security-headers: ${2 + paden.length} paden gecontroleerd, alle headers gelijk aan hosting/security-headers.json.`)
    }
  } catch (e) {
    console.error(e instanceof ConfigFout ? `security-headers: configuratiefout: ${e.message}` : `security-headers: onverwachte fout (${e?.name ?? 'Error'})`)
    process.exitCode = 2
  }
}
