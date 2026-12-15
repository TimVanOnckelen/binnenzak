#!/usr/bin/env node
// Security-headers van de app (#2, ADR-0001, architectuur §8.1).
//
// hosting/security-headers.json is de enige bron. Dit module laadt en valideert dat bestand
// voor vite preview (vite.config.ts), de tests en de controle na de deploy:
//
//   node scripts/security-headers.mjs --controleer https://app.binnenzak.be [--pad /assets/x.js]...
//   node scripts/security-headers.mjs --build dist/index.html
//   node scripts/security-headers.mjs --config hosting/site-security-headers.json --streng --controleer https://binnenzak.be
//
// --streng (#110, review): faalt ook op headers die live extra meekomen en die ADR-0014 punt 1
// en 3 uitsluiten (cookies, rapportage-eindpunten, preconnect/doorverwijzing, CORS). Waarom
// opt-in: de app had die controle niet; ze daar aanzetten hoort in een eigen issue, zodat een
// deploy van de app niet onverwacht rood wordt.
//
// --fout-pad (#110, tweede review): een pad dat niet bestaat. Verwacht een echt 404-antwoord van
// de Pull Zone en past daarop de denylist van --streng toe. Waarom: een Edge Rule of foutpagina
// van Bunny die alleen op een 404 een NEL- of Report-To-header zet, laat de browser rapporten
// buiten binnenzak.be sturen; Playwright (L3) ziet die niet als verzoek van de pagina. Waarom
// alleen de denylist en niet de verwachte headers: of Bunny de Edge Rules ook op een 404 toepast,
// is nog niet geweten (spec website §11); een ontbrekende CSP op een statische foutpagina lekt
// niets, een rapportage-eindpunt wel. Alleen samen met --streng: zonder denylist zou een foutpad
// niets controleren en toch groen geven.
//
// --config (#110): de publieke website heeft een eigen headersbestand (ADR-0014). Zonder --config
// is het altijd hosting/security-headers.json van de app, zoals voorheen.
//
// vergelijkt de headers die de live site echt stuurt met het bestand. Bunny zet ze via Edge
// Rules die een mens manueel aanmaakt (docs/hosting/bunny.md); zonder deze controle zou een
// vergeten of verkeerd overgetypte regel onopgemerkt blijven.
//
// Exitcodes: 0 = alles gelijk, 1 = afwijking(en), 2 = configuratiefout of onverwachte fout.
//
// Bewust zonder dependencies, net als de privacy-guard.

import { readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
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
export function vergelijkHeaders(verwacht, ontvangen, bron = 'hosting/security-headers.json') {
  const afwijkingen = []
  for (const [naam, waarde] of Object.entries(verwacht)) {
    const echt = ontvangen.get(naam)
    if (echt === null) afwijkingen.push(`${naam}: ontbreekt`)
    else if (normaliseer(echt) !== normaliseer(waarde)) afwijkingen.push(`${naam}: wijkt af van ${bron}`)
  }
  return afwijkingen
}

/**
 * Headers die live nooit mogen meekomen bij --streng (ADR-0014 punt 1 en 3, ADR-0001).
 *
 * Waarom een denylist naast de vergelijking: vergelijkHeaders kijkt alleen of de verwachte
 * headers er zijn. Een extra Edge Rule of een Bunny-functie (Shield, bot-challenge, CORS-optie)
 * kan headers toevoegen die niet in het bestand staan, dus de site-guard (H3/H4) ziet ze niet:
 * - Set-Cookie: de bezoeker bewaart een cookie, terwijl /privacy.html "geen cookies" belooft;
 * - NEL, Report-To, Reporting-Endpoints, Content-Security-Policy-Report-Only: de browser stuurt
 *   rapporten (IP, URL, tijdstip) naar een eindpunt buiten de pagina, en dat verkeer verschijnt
 *   niet als verzoek van de pagina in Playwright (L3);
 * - Link (preconnect/preload) en Refresh: verkeer of een doorverwijzing naar een andere host
 *   zonder dat de HTML het toont;
 * - Access-Control-Allow-*: de site heeft geen CORS nodig, en het opent bronnen voor andere sites;
 * - Clear-Site-Data: hoort niet bij een site zonder opslag, en is dezelfde lijst als H4.
 * Bewust een denylist en geen allowlist: een CDN stuurt altijd eigen headers (Server, CDN-Cache,
 * Date, ETag), die we niet kunnen opsommen zonder bij elke wijziging van Bunny rood te worden.
 */
const VERBODEN_LIVE = /^(set-cookie|nel|report-to|reporting-endpoints|link|refresh|access-control-allow-.*|content-security-policy-report-only|clear-site-data)$/

/** Namen (kleine letters, gesorteerd) van de verboden headers in een Headers-object. */
export function verbodenLiveHeaders(ontvangen) {
  const namen = new Set()
  for (const naam of ontvangen.keys()) {
    const klein = naam.toLowerCase()
    if (VERBODEN_LIVE.test(klein)) namen.add(klein)
  }
  // Set-Cookie staat in fetch apart; keys() toont het, maar voor de zekerheid ook getSetCookie().
  if (typeof ontvangen.getSetCookie === 'function' && ontvangen.getSetCookie().length) namen.add('set-cookie')
  return [...namen].sort()
}

/**
 * Haalt elk pad op bij de live site en vergelijkt headers en Cache-Control.
 * Volgt geen redirects: een redirect naar een andere host zou anders de headers van die
 * host controleren.
 */
export async function controleerLive(
  basis,
  {
    config = laadSecurityHeaders(),
    paden = ['/', '/index.html'],
    foutPaden = [],
    fetch: f = fetch,
    bron = 'hosting/security-headers.json',
    streng = false,
  } = {},
) {
  let url
  try {
    url = new URL(basis)
  } catch {
    throw new ConfigFout('ongeldig adres')
  }
  if (url.protocol !== 'https:') throw new ConfigFout('alleen https-adressen')
  if (foutPaden.length && !streng) throw new ConfigFout('foutpaden vragen streng: zonder denylist controleren ze niets')
  for (const pad of [...paden, ...foutPaden]) {
    if (!pad.startsWith('/')) throw new ConfigFout(`pad moet met / beginnen: ${pad}`)
  }
  const fouten = []
  for (const pad of foutPaden) {
    const res = await f(new URL(pad, url).href, { method: 'GET', redirect: 'manual', cache: 'no-store' })
    if (res.status !== 404) {
      // Geen Location of andere waarde in de log: alleen pad en status.
      fouten.push(`${pad} gaf status ${res.status}, verwacht 404 (echt foutantwoord van de Pull Zone)`)
    } else {
      for (const naam of verbodenLiveHeaders(res.headers)) fouten.push(`${pad} ${naam}: verboden header op het 404-antwoord (ADR-0014), zet de Bunny-functie of Edge Rule uit`)
    }
    await res.body?.cancel()
  }
  for (const pad of paden) {
    const res = await f(new URL(pad, url).href, { method: 'GET', redirect: 'manual', cache: 'no-store' })
    if (res.status !== 200) {
      fouten.push(`${pad} gaf status ${res.status}`)
      continue
    }
    const afwijkingen = vergelijkHeaders(config.headers, res.headers, bron)
    // Alleen de naam: de waarde van een cookie of rapportage-eindpunt hoort niet in een CI-log.
    if (streng) for (const naam of verbodenLiveHeaders(res.headers)) afwijkingen.push(`${naam}: verboden header (ADR-0014), zet de Bunny-functie of Edge Rule uit`)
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

const MET_WAARDE = new Set(['--controleer', '--build', '--pad', '--fout-pad', '--config'])
const ZONDER_WAARDE = new Set(['--streng'])

/**
 * Leest de opdrachtregel. Strikt: een onbekende of dubbele optie, of een optie zonder waarde,
 * is een configuratiefout. Waarom: een tikfout als `--confg` zou anders stil de headers van de
 * app controleren in plaats van die van de site, en de controle zou groen zijn voor het
 * verkeerde bestand.
 */
export function leesArgumenten(args, cwd = process.cwd()) {
  const enkel = {}
  const paden = []
  const foutPaden = []
  for (let i = 0; i < args.length; i++) {
    const optie = args[i]
    if (ZONDER_WAARDE.has(optie)) {
      if (optie in enkel) throw new ConfigFout(`${optie} staat er twee keer`)
      enkel[optie] = true
      continue
    }
    if (!MET_WAARDE.has(optie)) throw new ConfigFout(`onbekende optie of argument op positie ${i + 1}`)
    const waarde = args[i + 1]
    if (waarde === undefined || waarde.startsWith('--')) throw new ConfigFout(`${optie} vraagt een waarde`)
    i++
    if (optie === '--pad') {
      paden.push(waarde)
      continue
    }
    if (optie === '--fout-pad') {
      foutPaden.push(waarde)
      continue
    }
    if (optie in enkel) throw new ConfigFout(`${optie} staat er twee keer`)
    enkel[optie] = waarde
  }
  const controleer = enkel['--controleer']
  const build = enkel['--build']
  if ((controleer === undefined) === (build === undefined)) {
    throw new ConfigFout('gebruik: [--config bestand.json] [--streng] --controleer https://host [--pad /pad]... of --build dist/index.html')
  }
  let configPad = HEADERS_PAD
  let bron = 'hosting/security-headers.json'
  if (enkel['--config'] !== undefined) {
    if (!enkel['--config'].endsWith('.json')) throw new ConfigFout('--config verwacht een .json-bestand')
    configPad = resolve(cwd, enkel['--config'])
    bron = relative(cwd, configPad).split(sep).join('/')
  }
  const streng = enkel['--streng'] === true
  if (build !== undefined) {
    // --streng gaat over live antwoorden; bij --build zou het stil niets doen.
    if (streng) throw new ConfigFout('--streng hoort bij --controleer, niet bij --build')
    if (foutPaden.length) throw new ConfigFout('--fout-pad hoort bij --controleer, niet bij --build')
    return { modus: 'build', bestand: build, paden, configPad, bron }
  }
  // Zonder denylist zou een foutpad niets controleren en toch groen geven.
  if (foutPaden.length && !streng) throw new ConfigFout('--fout-pad vraagt --streng')
  return { modus: 'controleer', basis: controleer, paden, configPad, bron, streng, foutPaden }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const a = leesArgumenten(process.argv.slice(2))
    // De config eerst laden: een ongeldig of ontbrekend bestand stopt alles vóór er een verzoek vertrekt.
    const config = laadSecurityHeaders(a.configPad)
    if (a.modus === 'build') {
      // Vóór de upload: de build moet de meta-CSP als tweede laag hebben (zie metaCsp).
      let html
      try {
        html = readFileSync(a.bestand, 'utf8')
      } catch (e) {
        throw new ConfigFout(`kan ${a.bestand} niet lezen (${e?.name ?? 'Error'})`)
      }
      const fouten = controleerMetaCsp(html, config.headers['Content-Security-Policy'] ?? '')
      if (fouten.length) {
        for (const f of fouten) console.error(`security-headers: ${f}`)
        process.exitCode = 1
      } else {
        console.log('security-headers: de build heeft de volledige meta-CSP vóór het eerste script.')
      }
    } else {
      const fouten = await controleerLive(a.basis, { config, paden: ['/', '/index.html', ...a.paden], foutPaden: a.foutPaden, bron: a.bron, streng: a.streng })
      if (fouten.length) {
        for (const f of fouten) console.error(`security-headers: ${f}`)
        console.error(`security-headers: de live headers wijken af van ${a.bron}. Pas de Edge Rules aan volgens docs/hosting/bunny.md.`)
        process.exitCode = 1
      } else {
        console.log(
          `security-headers: ${2 + a.paden.length} paden gecontroleerd, alle headers gelijk aan ${a.bron}` +
            (a.streng ? `, geen verboden extra headers; ${a.foutPaden.length} foutpad(en) gaven 404 zonder verboden headers.` : '.'),
        )
      }
    }
  } catch (e) {
    console.error(e instanceof ConfigFout ? `security-headers: configuratiefout: ${e.message}` : `security-headers: onverwachte fout (${e?.name ?? 'Error'})`)
    process.exitCode = 2
  }
}
