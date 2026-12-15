#!/usr/bin/env node
// Security-headers van de app (#2, ADR-0001, architectuur §8.1).
//
// hosting/security-headers.json is de enige bron. Dit module laadt en valideert dat bestand
// voor vite preview (vite.config.ts), de tests en de controle na de deploy:
//
//   node scripts/security-headers.mjs --controleer https://app.binnenzak.be [--pad /assets/x.js]...
//   node scripts/security-headers.mjs --build dist            (elke index.html onder dist/, #108)
//   node scripts/security-headers.mjs --build dist/index.html
//   node scripts/security-headers.mjs --config hosting/site-security-headers.json --streng --controleer https://binnenzak.be
//
// --streng (#110, review): faalt ook op headers die live extra meekomen en die ADR-0014 punt 1
// en 3 uitsluiten (cookies, rapportage-eindpunten, preconnect/doorverwijzing, CORS). Waarom
// opt-in: de app had die controle niet; ze daar aanzetten hoort in een eigen issue, zodat een
// deploy van de app niet onverwacht rood wordt.
//
// --fout-pad (#110, tweede en derde review): een pad dat niet bestaat. Verwacht een echt
// 404-antwoord van de Pull Zone en controleert daarop:
//   1. de denylist van --streng. Waarom: een Edge Rule of foutpagina van Bunny die alleen op een
//      404 een NEL- of Report-To-header zet, laat de browser rapporten buiten binnenzak.be sturen;
//      Playwright (L3) ziet die niet als verzoek van de pagina;
//   2. dat de body byte voor byte onze eigen dist/404.html is (--fout-sha256, SHA-256 zoals L1
//      voor index.html). Waarom: zonder die vergelijking is "het is onze statische 404.html" een
//      aanname. Toont Bunny zijn eigen foutpagina en laadt die iets van een ander domein, dan zou
//      alles anders groen blijven. Met de hash weten we dat de foutpagina alleen laadt wat onze
//      404.html laadt (eigen CSS, eigen favicon), en dat heeft de site-guard vóór de upload
//      gecontroleerd. L3 opent het foutpad bovendien in Chrome (apps/site/e2e/live.spec.ts).
// Waarom de verwachte headers (en dus de CSP) op het foutpad niet standaard geëist worden: of
// Bunny de Edge Rules ook op een 404 toepast, is nog niet geweten (spec website §11). Zolang dat
// onbekend is, maakt de hash de controle sluitend: de site heeft geen script en geen meta-CSP
// nodig, dus zonder CSP-header kan onze eigen 404.html nog altijd niets van elders laden.
// --fout-headers zet de eis aan zodra vaststaat dat de Edge Rules daar gelden (bunny.md §10.5).
// Alleen samen met --streng: zonder denylist zou een foutpad minder controleren dan het lijkt.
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

import { readFileSync, readdirSync, statSync } from 'node:fs'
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

const TOPSLEUTELS = new Set(['$comment', 'headers', 'cache', 'paden', 'hostnamen'])

// Een hostnaam in kleine letters, minstens twee labels, geen poort, geen wildcard. Waarom zo streng:
// elke hostnaam wordt letterlijk een trigger `https://<hostnaam><pad>` in Bunny (bunny.md §2,
// regels 1 en 8). Een * of een hoofdletter zou een patroon worden dat meer of minder raakt dan
// bedoeld, en dan krijgt een pagina de smalle CSP van de worker of de worker de CSP van een pagina.
const HOSTNAAM = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

/**
 * Valideert "hostnamen": de hostnamen die de Pull Zone bedient (#108, review). Verplicht zodra er
 * "paden" zijn. Waarom: een Edge Rule met een wildcard voor sw.js (een ster vóór /sw.js) raakt ook `/?x=/sw.js` als
 * Bunny de querystring meeneemt, en dan krijgt een pagina de smalle CSP van de worker, zonder
 * frame-ancestors. Met exacte URL's per hostnaam bestaat dat risico niet, en dan moet de lijst
 * hostnamen hier staan, zodat bunny.md er één-op-één mee te vergelijken is.
 */
function valideerHostnamen(hostnamen, paden) {
  if (hostnamen === undefined) {
    if (Object.keys(paden).length) throw new ConfigFout('"paden" vraagt "hostnamen": de Edge Rules triggeren op exacte URL\'s per hostnaam')
    return []
  }
  if (!Array.isArray(hostnamen) || hostnamen.length === 0) throw new ConfigFout('"hostnamen" moet een niet-lege lijst zijn')
  const gezien = new Set()
  for (const h of hostnamen) {
    if (typeof h !== 'string' || !HOSTNAAM.test(h)) throw new ConfigFout('hostnamen: ongeldige hostnaam (kleine letters, geen poort, geen wildcard)')
    if (gezien.has(h)) throw new ConfigFout(`hostnamen: "${h}" staat er twee keer in`)
    gezien.add(h)
  }
  return [...hostnamen]
}

/**
 * De exacte URL's waarop de Edge Rules voor een pad uit "paden" moeten triggeren: één per hostnaam
 * (bunny.md §2, regel 8, en de uitzondering op regel 1). Bewust geen patroon (zie valideerHostnamen).
 */
export function edgeRuleUrls(config, pad) {
  if (!Object.prototype.hasOwnProperty.call(config.paden ?? {}, pad)) throw new ConfigFout(`geen eigen headers voor ${pad}`)
  return (config.hostnamen ?? []).map((h) => `https://${h}${pad}`)
}

// Een exact pad, zonder *, querystring of `..`. Waarom exact: de Edge Rule van Bunny voor /sw.js
// (bunny.md §2, regel 8) en de uitzondering op regel 1 moeten precies dit ene bestand raken; een
// prefix zou ongemerkt ook andere bestanden een andere CSP geven.
const EXACT_PAD = /^\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*(?:\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*$/
// Bronnen die een CSP per pad mag noemen. Waarom zo smal (ADR-0017): de enige reden voor een
// eigen CSP is dat de service worker zijn eigen bestanden moet kunnen ophalen. Alles wat ruimer
// is dan 'self' (een extern domein, een wildcard, unsafe-*) zou de worker een weg naar buiten of
// een manier om code uit te voeren geven, en dat beslist alleen een nieuwe ADR.
const PAD_CSP_BRONNEN = new Set(["'self'", "'none'"])

function valideerPaden(paden) {
  if (paden === undefined) return {}
  if (paden === null || typeof paden !== 'object' || Array.isArray(paden)) throw new ConfigFout('"paden" moet een object zijn')
  const uit = {}
  for (const [pad, blok] of Object.entries(paden)) {
    if (!EXACT_PAD.test(pad) || pad.split('/').includes('..')) throw new ConfigFout(`paden: "${pad}" is geen exact pad`)
    if (blok === null || typeof blok !== 'object' || Array.isArray(blok)) throw new ConfigFout(`paden ${pad}: verwacht een object`)
    const namen = Object.keys(blok)
    // Alleen de CSP mag per pad verschillen: de andere zes headers gelden via de Edge Rules op `*`
    // voor elk antwoord, en een tweede bron per pad zou een dubbele header geven.
    if (namen.length !== 1 || namen[0] !== 'Content-Security-Policy') {
      throw new ConfigFout(`paden ${pad}: alleen "Content-Security-Policy" mag per pad verschillen`)
    }
    const csp = geldigeWaarde(blok['Content-Security-Policy'], `paden ${pad}`)
    const delen = parseCsp(csp)
    for (const [directive, bronnen] of delen) {
      if (bronnen.length === 0) throw new ConfigFout(`paden ${pad}: ${directive} zonder bron`)
      for (const b of bronnen) if (!PAD_CSP_BRONNEN.has(b)) throw new ConfigFout(`paden ${pad}: ${directive} noemt een bron buiten 'self' en 'none'`)
    }
    // Zonder default-src en connect-src is de policy niet aantoonbaar smal: een ontbrekende
    // default-src laat alles toe wat niet genoemd is.
    if (!delen.has('default-src') || !delen.has('connect-src')) throw new ConfigFout(`paden ${pad}: default-src en connect-src zijn verplicht`)
    uit[pad] = { 'Content-Security-Policy': csp }
  }
  return uit
}

/**
 * De headers die een pad moet krijgen: de gewone uit "headers", met de CSP uit "paden" als dat
 * pad er exact in staat. De querystring telt niet (Bunny en de browser negeren ze voor het bestand).
 */
export function headersVoorPad(config, pad) {
  const zuiver = String(pad).split(/[?#]/)[0]
  const eigen = Object.prototype.hasOwnProperty.call(config.paden ?? {}, zuiver) ? config.paden[zuiver] : undefined
  return eigen ? { ...config.headers, ...eigen } : { ...config.headers }
}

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
  const paden = valideerPaden(json.paden)
  const hostnamen = valideerHostnamen(json.hostnamen, paden)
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
  if (cache === undefined) return { headers: { ...headers }, cache: [], paden, hostnamen }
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

  return { headers: { ...headers }, cache: cache.map((r) => ({ patroon: r.patroon, cacheControl: r.cacheControl })), paden, hostnamen }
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

/**
 * Alle index.html-bestanden onder een map, gesorteerd (#108, C2). Waarom elke index.html: shell en
 * apps delen één origin en dus één opslag; een app zonder tweede laag beschermt de opslag van alle
 * apps minder (shell.md §8, §10.2 punt 6).
 */
export function indexBestanden(map) {
  const uit = []
  const loop = (dir) => {
    for (const naam of readdirSync(dir).sort()) {
      const volledig = join(dir, naam)
      const st = statSync(volledig)
      if (st.isDirectory()) loop(volledig)
      else if (st.isFile() && naam === 'index.html') uit.push(volledig)
    }
  }
  loop(map)
  return uit.sort()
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
//
// Speculation-Rules (#110, derde review): wijst naar een JSON met regels voor prefetch en
// prerender, en die JSON mag op een andere host staan; de browser haalt hem buiten de pagina om.
const VERBODEN_LIVE = /^(set-cookie|nel|report-to|reporting-endpoints|link|refresh|speculation-rules|access-control-allow-.*|content-security-policy-report-only|clear-site-data)$/

// Alt-Svc (RFC 7838): protocol-id "=" quoted-string met [host] ":" poort, gevolgd door
// parameters (ma=, persist=). Bewust streng: wat we niet kunnen lezen, laten we niet door.
const ALT_SVC_ITEM = /^([!#$%&'*+.^_`|~0-9A-Za-z-]+)="([^"]*)"((?:\s*;\s*[!#$%&'*+.^_`|~0-9A-Za-z-]+=(?:[!#$%&'*+.^_`|~0-9A-Za-z-]+|"[^"]*"))*)$/
const ALT_SVC_AUTORITEIT = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]*):([0-9]{1,5})$/

/**
 * Geeft true als een Alt-Svc-waarde een andere host dan `eigenHost` noemt, of niet te lezen is.
 *
 * Waarom (#110, derde review): met Alt-Svc opent de browser een volgende verbinding naar het
 * genoemde alternatief, zonder dat Playwright (L3) dat als verzoek naar die host ziet. Een
 * alternatief zonder host (h3=":443", de gewone HTTP/3-aankondiging van een CDN) of met
 * dezelfde host blijft bij binnenzak.be en mag. "clear" wist alternatieven en mag ook.
 */
export function altSvcNoemtAndereHost(waarde, eigenHost) {
  const zuiver = String(waarde).trim()
  if (zuiver === 'clear') return false
  if (zuiver === '') return true
  const eigen = String(eigenHost ?? '').toLowerCase()
  for (const deel of zuiver.split(',')) {
    const item = ALT_SVC_ITEM.exec(deel.trim())
    if (!item) return true
    const autoriteit = ALT_SVC_AUTORITEIT.exec(item[2])
    if (!autoriteit) return true
    const host = autoriteit[1].toLowerCase()
    if (host !== '' && host !== eigen) return true
  }
  return false
}

/**
 * Namen (kleine letters, gesorteerd) van de verboden headers in een Headers-object. Met
 * `eigenHost` telt ook een Alt-Svc die een andere host noemt; zonder `eigenHost` telt elke
 * Alt-Svc met een host als verboden (geen host om mee te vergelijken = niet te beoordelen).
 */
export function verbodenLiveHeaders(ontvangen, eigenHost) {
  const namen = new Set()
  for (const naam of ontvangen.keys()) {
    const klein = naam.toLowerCase()
    if (VERBODEN_LIVE.test(klein)) namen.add(klein)
  }
  const altSvc = ontvangen.get('alt-svc')
  if (altSvc !== null && altSvcNoemtAndereHost(altSvc, eigenHost)) namen.add('alt-svc')
  // Set-Cookie staat in fetch apart; keys() toont het, maar voor de zekerheid ook getSetCookie().
  if (typeof ontvangen.getSetCookie === 'function' && ontvangen.getSetCookie().length) namen.add('set-cookie')
  return [...namen].sort()
}

// Bovengrens voor de body van een foutpad. Onze 404.html is een paar kB; een groter antwoord is
// in elk geval niet het onze, en een onbegrensde lees zou een CI-runner kunnen laten vastlopen.
const MAX_FOUT_BODY = 256 * 1024
const SHA256_HEX = /^[0-9a-f]{64}$/

/** Leest hoogstens `max` bytes van de body. Geeft null als de body groter is. */
async function leesBegrensd(res, max) {
  if (!res.body) return new Uint8Array(0)
  const lezer = res.body.getReader()
  const delen = []
  let totaal = 0
  for (;;) {
    const { done, value } = await lezer.read()
    if (done) break
    totaal += value.byteLength
    if (totaal > max) {
      await lezer.cancel()
      return null
    }
    delen.push(value)
  }
  const bytes = new Uint8Array(totaal)
  let i = 0
  for (const d of delen) {
    bytes.set(d, i)
    i += d.byteLength
  }
  return bytes
}

/** SHA-256 in kleine hex, via WebCrypto (geen eigen cryptografie). */
async function sha256Hex(bytes) {
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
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
    foutSha256,
    foutHeaders = false,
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
  // Zonder hash zou een foutpagina van Bunny (met iets van een ander domein) groen blijven.
  if (foutPaden.length && (typeof foutSha256 !== 'string' || !SHA256_HEX.test(foutSha256))) {
    throw new ConfigFout('foutpaden vragen foutSha256: de SHA-256 (64 tekens kleine hex) van dist/404.html')
  }
  if (foutHeaders && !foutPaden.length) throw new ConfigFout('foutHeaders zonder foutpaden doet niets')
  for (const pad of [...paden, ...foutPaden]) {
    if (!pad.startsWith('/')) throw new ConfigFout(`pad moet met / beginnen: ${pad}`)
    // `//elders.example/` begint ook met / maar is voor new URL een andere host. Dan zou de controle
    // de headers van die host vergelijken en groen kunnen zijn voor de verkeerde site.
    if (new URL(pad, url).origin !== url.origin) throw new ConfigFout('pad wijst naar een andere host')
  }
  const fouten = []
  for (const pad of foutPaden) {
    const res = await f(new URL(pad, url).href, { method: 'GET', redirect: 'manual', cache: 'no-store' })
    if (res.status !== 404) {
      // Geen Location of andere waarde in de log: alleen pad en status.
      fouten.push(`${pad} gaf status ${res.status}, verwacht 404 (echt foutantwoord van de Pull Zone)`)
      await res.body?.cancel()
      continue
    }
    for (const naam of verbodenLiveHeaders(res.headers, url.hostname)) fouten.push(`${pad} ${naam}: verboden header op het 404-antwoord (ADR-0014), zet de Bunny-functie of Edge Rule uit`)
    if (foutHeaders) for (const a of vergelijkHeaders(config.headers, res.headers, bron)) fouten.push(`${pad} ${a}`)
    // Alleen of de body gelijk is, nooit de body zelf: een vreemde foutpagina hoort niet in een CI-log.
    const body = await leesBegrensd(res, MAX_FOUT_BODY)
    if (body === null) fouten.push(`${pad} body van het 404-antwoord is te groot (meer dan ${MAX_FOUT_BODY} bytes), dus niet onze dist/404.html`)
    else if ((await sha256Hex(body)) !== foutSha256) {
      fouten.push(`${pad} body van het 404-antwoord is niet gelijk aan dist/404.html (SHA-256): toont Bunny een eigen foutpagina? Zie docs/hosting/bunny.md §10.5`)
    }
  }
  for (const pad of paden) {
    const res = await f(new URL(pad, url).href, { method: 'GET', redirect: 'manual', cache: 'no-store' })
    if (res.status !== 200) {
      fouten.push(`${pad} gaf status ${res.status}`)
      continue
    }
    const verwacht = headersVoorPad(config, pad)
    const afwijkingen = []
    // fetch voegt een header die twee keer komt samen met ", ". Een CSP bevat zelf nooit een
    // komma, dus een komma betekent twee Edge Rules op hetzelfde antwoord (#108: regel 1 en regel 8
    // op /sw.js). De browser past dan beide policies toe, en de worker kan niets meer ophalen.
    const ontvangenCsp = res.headers.get('content-security-policy')
    if (ontvangenCsp !== null && ontvangenCsp.includes(',') && !String(verwacht['Content-Security-Policy'] ?? '').includes(',')) {
      afwijkingen.push('Content-Security-Policy: staat er meer dan één keer (twee Edge Rules op dit pad?)')
    } else {
      afwijkingen.push(...vergelijkHeaders(verwacht, res.headers, bron))
      // #108, review: een pad dat zelf geen eigen CSP heeft (bv. /?x=/sw.js) maar wel de smalle CSP
      // van een pad uit "paden" krijgt, wijst op een Edge Rule met een patroon in plaats van een
      // exacte URL. Een eigen melding, omdat de oorzaak dan in Bunny zit en niet in de build: die
      // pagina mist frame-ancestors en de gewone connect-src van de header.
      const zuiver = String(pad).split(/[?#]/)[0]
      if (ontvangenCsp !== null && !Object.prototype.hasOwnProperty.call(config.paden ?? {}, zuiver)) {
        for (const [eigenPad, blok] of Object.entries(config.paden ?? {})) {
          if (normaliseer(ontvangenCsp) === normaliseer(blok['Content-Security-Policy'])) {
            afwijkingen.push(`Content-Security-Policy: kreeg de CSP van ${eigenPad}; de trigger van die Edge Rule is niet exact (bunny.md §2, regel 8)`)
          }
        }
      }
    }
    // Alleen de naam: de waarde van een cookie of rapportage-eindpunt hoort niet in een CI-log.
    if (streng) for (const naam of verbodenLiveHeaders(res.headers, url.hostname)) afwijkingen.push(`${naam}: verboden header (ADR-0014), zet de Bunny-functie of Edge Rule uit`)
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

const MET_WAARDE = new Set(['--controleer', '--build', '--pad', '--fout-pad', '--fout-sha256', '--config'])
const ZONDER_WAARDE = new Set(['--streng', '--fout-headers'])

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
    throw new ConfigFout('gebruik: [--config bestand.json] [--streng] --controleer https://host [--pad /pad]... of --build dist (of één index.html)')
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
    if (enkel['--fout-sha256'] !== undefined || enkel['--fout-headers']) throw new ConfigFout('--fout-sha256 en --fout-headers horen bij --controleer, niet bij --build')
    return { modus: 'build', bestand: build, paden, configPad, bron }
  }
  // Zonder denylist zou een foutpad niets controleren en toch groen geven.
  if (foutPaden.length && !streng) throw new ConfigFout('--fout-pad vraagt --streng')
  const foutSha256 = enkel['--fout-sha256']
  const foutHeaders = enkel['--fout-headers'] === true
  // Zonder hash is "het is onze eigen 404.html" een aanname (zie --fout-pad bovenaan).
  if (foutPaden.length && foutSha256 === undefined) throw new ConfigFout('--fout-pad vraagt --fout-sha256 (de SHA-256 van dist/404.html)')
  if (foutSha256 !== undefined && !SHA256_HEX.test(foutSha256)) throw new ConfigFout('--fout-sha256 verwacht 64 tekens kleine hex')
  if ((foutSha256 !== undefined || foutHeaders) && !foutPaden.length) throw new ConfigFout('--fout-sha256 en --fout-headers vragen --fout-pad')
  return { modus: 'controleer', basis: controleer, paden, configPad, bron, streng, foutPaden, foutSha256, foutHeaders }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const a = leesArgumenten(process.argv.slice(2))
    // De config eerst laden: een ongeldig of ontbrekend bestand stopt alles vóór er een verzoek vertrekt.
    const config = laadSecurityHeaders(a.configPad)
    if (a.modus === 'build') {
      // Vóór de upload: de build moet de meta-CSP als tweede laag hebben (zie metaCsp).
      // Een map: elke index.html eronder (#108, C2). Een bestand: alleen dat bestand.
      let bestanden
      try {
        bestanden = statSync(a.bestand).isDirectory() ? indexBestanden(a.bestand) : [a.bestand]
      } catch (e) {
        throw new ConfigFout(`kan ${a.bestand} niet lezen (${e?.name ?? 'Error'})`)
      }
      // Een scan die niets vindt, lijkt groen maar bewijst niets (bv. een verkeerde map).
      if (bestanden.length === 0) throw new ConfigFout(`geen index.html gevonden onder ${a.bestand}`)
      let fout = false
      for (const bestand of bestanden) {
        let html
        try {
          html = readFileSync(bestand, 'utf8')
        } catch (e) {
          throw new ConfigFout(`kan ${bestand} niet lezen (${e?.name ?? 'Error'})`)
        }
        const naam = relative(process.cwd(), bestand).split(sep).join('/')
        for (const f of controleerMetaCsp(html, config.headers['Content-Security-Policy'] ?? '')) {
          console.error(`security-headers: ${naam}: ${f}`)
          fout = true
        }
      }
      if (fout) process.exitCode = 1
      else console.log(`security-headers: ${bestanden.length} index.html-bestand(en) met de volledige meta-CSP vóór het eerste script.`)
    } else {
      const fouten = await controleerLive(a.basis, { config, paden: ['/', '/index.html', ...a.paden], foutPaden: a.foutPaden, foutSha256: a.foutSha256, foutHeaders: a.foutHeaders, bron: a.bron, streng: a.streng })
      if (fouten.length) {
        for (const f of fouten) console.error(`security-headers: ${f}`)
        console.error(`security-headers: de live headers wijken af van ${a.bron}. Pas de Edge Rules aan volgens docs/hosting/bunny.md.`)
        process.exitCode = 1
      } else {
        console.log(
          `security-headers: ${2 + a.paden.length} paden gecontroleerd, alle headers gelijk aan ${a.bron}` +
            (a.streng ? `, geen verboden extra headers; ${a.foutPaden.length} foutpad(en) gaven 404 met onze eigen 404.html en zonder verboden headers${a.foutHeaders ? ', met de verwachte headers' : ''}.` : '.'),
        )
      }
    }
  } catch (e) {
    console.error(e instanceof ConfigFout ? `security-headers: configuratiefout: ${e.message}` : `security-headers: onverwachte fout (${e?.name ?? 'Error'})`)
    process.exitCode = 2
  }
}
