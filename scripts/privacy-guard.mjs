#!/usr/bin/env node
// Privacy-guard (ADR-0001, architectuur §8.6, issue #6).
//
// Faalt als er in de broncode of in de build een extern domein opduikt dat niet op de
// allowlist (scripts/privacy-allowlist.json) staat. Dit is een vangnet in CI, geen garantie:
// een URL die pas in runtime wordt opgebouwd, ziet een tekstscan niet. De echte garantie is
// de CSP in de hosting-headers (#2, B-05).
//
//   node scripts/privacy-guard.mjs          bronbestanden (apps/, packages/, services/, docs/*.html)
//   node scripts/privacy-guard.mjs          ook: de CSP per pad in hosting/security-headers.json (ADR-0017)
//   node scripts/privacy-guard.mjs --dist   build-output (dist/, met de shell, dist/gezinsplan/ en sw.js), na `npm run build`
//
// Exitcodes: 0 = geen overtredingen, 1 = overtreding(en), 2 = configuratiefout of niets gescand.
//
// Bewust zonder dependencies: de guard moet zelf niet afhangen van code die hij bewaakt.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = join(SCRIPT_DIR, '..')
export const ALLOWLIST_PAD = join(SCRIPT_DIR, 'privacy-allowlist.json')

export class ConfigFout extends Error {}

// Gereserveerd in RFC 2606 en RFC 6761: deze namen resolven nooit naar een host op het
// internet, dus er kan niets naartoe lekken. example.com/.org/.net zijn wél echte domeinen
// (IANA beantwoordt ze) en staan daarom bewust niet in deze lijst.
// Geen 'localhost': dat resolvet wel, naar de pc van de gebruiker zelf (een lokale agent of malware kan meeluisteren).
const GERESERVEERDE_TLDS = ['example', 'test', 'invalid']

const SOORTEN = new Set(['verbinding', 'tekst'])

// Strikte hostnaam in ASCII. Alles wat hier niet aan voldoet (een template `${host}`, een
// IDN met lookalike-tekens, percent-encoding, een wildcard) geldt als overtreding: wat we
// niet kunnen beoordelen, laten we niet door.
const HOSTNAAM = /^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?)*$/
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
const IPV6 = /^\[[0-9a-f:.]+\]$/
const ONGELDIG = '(ongeldige host)'

// Tekens die een authority (user:pw@host:poort) afsluiten. De backslash staat erin zodat
// JSON-geëscapete URL's (`https:\/\/host\/pad`) netjes bij de host stoppen.
const AUTH = String.raw`[^\s/?#"'\x60<>()\\,;{}|^]*`

// Scheidingstekens vóór de host. De WHATWG-URL-parser (die van elke browser) behandelt bij
// een speciaal schema (http, https, ws, wss, ftp) `\` als `/` en slaat elk aantal extra
// slashes over: `///host`, `\\host`, `/\host` en `https:///host` laden allemaal van `host`.
// Daarom elke reeks van twee of meer `/` of `\`, wat ook de JSON-geëscapete vorm `\/\/` dekt.
// Per teken geteld, zoals in HTML en CSS: daar is `\\` letterlijk twee scheidingstekens.
// Te veel vangen (een JS-string `'\\pad.js'`, runtime `\pad.js`) is een vals alarm; te weinig
// is een lek.
const SEP = String.raw`[\/\\]{2,}`

// Dezelfde reeks, maar gelezen als JS-stringescapes: `\\` is runtime één backslash, `\/` één
// slash. Nodig om `"\\$&"` (een escape-helper in geminificeerde code, runtime `\$&`) niet als
// URL met runtime-host te melden, terwijl `\`\\\\${host}\`` (runtime `\\host`) wel telt.
const SEP_JS = String.raw`(?:\\\\|\\\/|\/){2,}`

// Absolute URL's. Geen \b ervoor: `xhttps://host` vangen is veiliger dan het missen.
const ABSOLUUT = new RegExp(String.raw`(?:https?|wss?|ftp):${SEP}(${AUTH})`, 'gi')

// Een schema dat verschilt van dat van de pagina, heeft geen slashes nodig: `wss:host` en
// `ws:/host` zijn voor de browser `wss://host` en `ws://host`, en `http:host` wordt voor een
// afbeelding automatisch `https://host`. https zelf staat hier niet in: op een https-pagina
// is `https:host` een relatief pad. De woordgrens ervoor en de filter isExternRelatief houden
// minified objectsleutels (`{ws:e,rows:n}`) buiten de treffers.
const SCHEMA_ZONDER_SLASHES = new RegExp(String.raw`(?<![\w$.\-])(?:http|wss?|ftp):[\/\\]?(${AUTH})`, 'gi')

/** Een host met een echte TLD (letters of xn--), een IPv4- of een IPv6-adres. */
export function heeftEchteTld(host) {
  // Zonder slashes is een ongeldige host geen URL die de browser kan opvragen (bv. minified `WS:$y`).
  if (host === ONGELDIG) return false
  if (host.startsWith('[') || /^\d+(\.\d+){0,3}$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true
  const tld = host.split('.').pop() ?? ''
  return /^[a-z]{2,63}$/i.test(tld) || /^xn--[a-z0-9-]+$/i.test(tld)
}

// Protocol-relatieve URL's (`//host/x`) erven het schema van de pagina en laden dus ook
// extern. Buiten strings (zie STRING_RELATIEF) zoeken we ze alleen in laadcontexten,
// omdat `//` in JS ook commentaar is.
const RELATIEF = [
  // CSS: url(//host), url('//host')
  new RegExp(String.raw`url\(\s*['"]?\s*${SEP}(${AUTH})`, 'gi'),
  // CSS: @import '//host' of @import url(//host) (die laatste vangt ook de regel hierboven)
  new RegExp(String.raw`@import\s+['"]\s*${SEP}(${AUTH})`, 'gi'),
  // HTML/SVG/JSX-attributen en JS-eigenschappen. Bewust zonder woordgrens ervoor, zodat ook
  // `data-src` en `imgsrc` meetellen (lazy-loading-bibliotheken).
  new RegExp(
    String.raw`(?:xlink:href|href|src|srcset|action|poster)\s*(?:=\s*\{?\s*['"\x60]?|:\s*['"\x60])[ \t]*${SEP}(${AUTH})`,
    'gi',
  ),
]

// Protocol-relatief aan het begin van een stringliteral, in elke bestandssoort (bron en
// dist): `fetch('//host')`, `import("//host")`, `navigator.sendBeacon(\`//host\`)`,
// `new URL('//host', location)`, `xhr.open('POST', '//host')`, `new WebSocket('//host')`.
// Een lijst van aanroepen zou altijd een API missen (en minificatie hernoemt variabelen),
// daarom kijken we naar de string zelf. Ook `///host`, `\\host` en de JSON-vorm (zie SEP).
// Om valse alarmen door commentaar in strings (`'// tekst'`) en prefixen (`'//' + x`) te
// beperken, telt een treffer alleen als de host extern kan zijn (zie isExternRelatief).
// Twee lezingen, omdat dezelfde tekst in JS en in HTML iets anders betekent:
// - als JS-string (SEP_JS): elke host die extern kan zijn, ook een onleesbare runtime-host;
// - letterlijk (SEP, voor HTML/SVG): alleen een leesbare host met punt of IP-adres, zodat
//   JS-escapes als `"\\$&"` geen vals alarm geven.
// Bewust geaccepteerde blinde vlek: `'/' + '/host'`, `'\x2f\x2fhost'` en andere opgesplitste
// of geëscapete strings. Daarvoor is de CSP (#2) de echte grens.
const STRING_RELATIEF = new RegExp(String.raw`['"\x60]\s*${SEP_JS}(${AUTH})`, 'g')
const STRING_RELATIEF_LETTERLIJK = new RegExp(String.raw`['"\x60]\s*${SEP}(${AUTH})`, 'g')

// De WHATWG-parser leest een host waarvan het laatste label een getal is (decimaal `1572395042`,
// hex `0x5db8d822`, octaal `0135`) als IPv4-adres. Zo'n host zonder punt is dus wél extern.
const EINDIGT_OP_GETAL = /(?:^|\.)(?:\d+|0x[0-9a-f]*)$/

// Een host zonder punt (`//foo`) is geen internetdomein; een punt, een IP-adres (ook numeriek
// of hex zonder punt) of een host die we niet kunnen lezen (`\`//${host}\``, een runtime-host)
// geldt wel als extern: wat we niet kunnen beoordelen, laten we niet door.
function isExternRelatief(host) {
  return host === ONGELDIG || host.includes('.') || IPV6.test(host) || EINDIGT_OP_GETAL.test(host)
}

// srcset bevat een lijst kandidaten; een protocol-relatieve tweede kandidaat valt buiten
// de attribuutregel hierboven.
const SRCSET = /srcset\s*=\s*(["'\x60])([^"'\x60]*)\1/gi

// Bestanden die geen tekst zijn, slaan we over. Ook als ze een URL in hun metadata hebben
// (XMP-namespaces in een JPEG): de browser laadt daar niets van.
const BINAIRE_EXTENSIES = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'pdf', 'zip', 'gz', 'br', 'wasm',
])

/** Haalt de genormaliseerde host uit een authority, of null als er geen host is. */
export function hostUitAuthority(authority) {
  // Credentials weg: ze horen niet in de uitvoer en de host staat na de laatste @.
  let host = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase()
  if (host.startsWith('[')) {
    const eind = host.indexOf(']')
    host = eind === -1 ? host : host.slice(0, eind + 1)
  } else {
    // Vierkante haken horen alleen rond een IPv6-adres. Elders sluiten ze de URL af,
    // zoals in de DSL-syntax `[qr: https://host]`.
    const haak = host.search(/[[\]]/)
    if (haak !== -1) host = host.slice(0, haak)
    const poort = host.indexOf(':')
    if (poort !== -1) host = host.slice(0, poort)
  }
  // Een slotpunt (`evil.org.`) is dezelfde host; zonder strippen zou hij langs een exacte
  // vergelijking kunnen glippen.
  host = host.replace(/\.+$/, '')
  // Geen host (bv. `'https://' + x` of `https://...` in commentaar): niets om te toetsen.
  // Dat is een bekende blinde vlek; zie de restrisico's in de README.
  if (host === '') return null
  if (HOSTNAAM.test(host) || IPV6.test(host)) return host
  return ONGELDIG
}

function regelStarts(tekst) {
  const starts = [0]
  for (let i = 0; i < tekst.length; i++) if (tekst.charCodeAt(i) === 10) starts.push(i + 1)
  return starts
}

function regelVan(starts, index) {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= index) lo = mid
    else hi = mid - 1
  }
  return lo + 1
}

/** Alle hosts in een tekst, met regelnummer. Pure functie. */
export function vindHosts(tekst) {
  const starts = regelStarts(tekst)
  const treffers = []
  const voegToe = (authority, index) => {
    const host = hostUitAuthority(authority)
    if (host !== null) treffers.push({ host, regel: regelVan(starts, index) })
  }
  for (const m of tekst.matchAll(ABSOLUUT)) voegToe(m[1], m.index)
  for (const re of RELATIEF) for (const m of tekst.matchAll(re)) voegToe(m[1], m.index)
  for (const re of [STRING_RELATIEF, SCHEMA_ZONDER_SLASHES]) {
    for (const m of tekst.matchAll(re)) {
      // Tekens die geen enkele browser in een host aanvaardt (UTS46/STD3), zoals `{` in
      // `"\\p{L}"` uit een RegExp: dat is geen URL. Percent-encoding blijft wel een treffer.
      if (!m[1].startsWith('$') && /[{}()<>|^`"'\s]/.test(m[1])) continue
      const host = hostUitAuthority(m[1])
      if (host === null || !isExternRelatief(host)) continue
      // Minified code als `?ws:x.PARSER_MEDIA_TYPE` (DOMPurify) is geen URL: zonder slashes
      // melden we alleen hosts met een echte TLD (letters of punycode) of een IP-adres. Geen
      // enkele publieke TLD bevat een underscore of cijfers, dus dit sluit geen echt domein uit.
      if (re === SCHEMA_ZONDER_SLASHES && !heeftEchteTld(host)) continue
      treffers.push({ host, regel: regelVan(starts, m.index) })
    }
  }
  for (const m of tekst.matchAll(STRING_RELATIEF_LETTERLIJK)) {
    const host = hostUitAuthority(m[1])
    if (host !== null && host !== ONGELDIG && isExternRelatief(host)) {
      treffers.push({ host, regel: regelVan(starts, m.index) })
    }
  }
  for (const m of tekst.matchAll(SRCSET)) {
    for (const kandidaat of m[2].split(',')) {
      const k = kandidaat.trim().match(/^[/\\]{2,}([^\s/?#\\]*)/)
      if (k) voegToe(k[1], m.index)
    }
  }
  // Dezelfde host op dezelfde regel één keer melden (bv. srcset en attribuutregel samen).
  const gezien = new Set()
  return treffers
    .filter((t) => {
      const sleutel = `${t.regel} ${t.host}`
      if (gezien.has(sleutel)) return false
      gezien.add(sleutel)
      return true
    })
    .sort((a, b) => a.regel - b.regel || a.host.localeCompare(b.host))
}

/** Exacte match of gereserveerde TLD. Geen wildcards en geen subdomeinen: elk apart. */
export function isToegestaan(host, allowlist) {
  if (host === ONGELDIG) return false
  if (allowlist.has(host)) return true
  // Een IP-adres heeft nooit een gereserveerde TLD als laatste label, dus valt hier vanzelf door.
  return GERESERVEERDE_TLDS.some((tld) => host === tld || host.endsWith(`.${tld}`))
}

/** Valideert de allowlist tegen het schema en geeft een Set van domeinen. */
export function valideerAllowlist(json) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new ConfigFout('de allowlist moet een object zijn')
  }
  for (const sleutel of Object.keys(json)) {
    if (sleutel !== 'domeinen' && sleutel !== '$comment') {
      throw new ConfigFout(`onbekend veld in de allowlist: ${sleutel}`)
    }
  }
  if (!Array.isArray(json.domeinen)) throw new ConfigFout('de allowlist mist de lijst "domeinen"')
  const domeinen = new Set()
  json.domeinen.forEach((entry, i) => {
    const waar = `domeinen[${i}]`
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ConfigFout(`${waar} is geen object`)
    }
    for (const sleutel of Object.keys(entry)) {
      if (!['domein', 'soort', 'reden'].includes(sleutel)) throw new ConfigFout(`${waar}: onbekend veld ${sleutel}`)
    }
    const { domein, soort, reden } = entry
    // Een domein zonder reden is een domein waarover niemand bewust beslist heeft.
    if (typeof reden !== 'string' || reden.trim() === '') throw new ConfigFout(`${waar}: "reden" ontbreekt`)
    if (!SOORTEN.has(soort)) throw new ConfigFout(`${waar}: "soort" moet "verbinding" of "tekst" zijn`)
    // Alleen kleine letters en een geldige hostnaam: zo kan een entry nooit stil niets matchen
    // (hoofdletters) of te veel matchen (wildcard, IP-reeks).
    if (typeof domein !== 'string' || !HOSTNAAM.test(domein) || !domein.includes('.')) {
      throw new ConfigFout(`${waar}: "domein" moet een hostnaam in kleine letters zijn, zonder schema of wildcard`)
    }
    if (IPV4.test(domein) || /^[\d.]+$/.test(domein)) throw new ConfigFout(`${waar}: een IP-adres mag niet op de allowlist`)
    if (domeinen.has(domein)) throw new ConfigFout(`${waar}: ${domein} staat er dubbel in`)
    domeinen.add(domein)
  })
  return domeinen
}

export function laadAllowlist(pad = ALLOWLIST_PAD) {
  let tekst
  try {
    tekst = readFileSync(pad, 'utf8')
  } catch {
    throw new ConfigFout(`allowlist niet leesbaar: ${pad}`)
  }
  let json
  try {
    json = JSON.parse(tekst)
  } catch {
    throw new ConfigFout(`allowlist is geen geldige JSON: ${pad}`)
  }
  return valideerAllowlist(json)
}

/** Scant bestanden in het geheugen. Pure functie: [{pad, inhoud}] -> [{pad, regel, host}]. */
export function scanBestanden(bestanden, allowlist) {
  const overtredingen = []
  for (const { pad, inhoud } of bestanden) {
    for (const { host, regel } of vindHosts(inhoud)) {
      if (!isToegestaan(host, allowlist)) overtredingen.push({ pad, regel, host })
    }
  }
  return overtredingen
}

/**
 * Uitvoer per overtreding: alleen pad, regel en host. Nooit de regel zelf: in de build kan
 * die op een geminificeerde regel van een megabyte staan, en in principe kan er tekst in
 * zitten die niet in een CI-log hoort (ADR-0001: logs bevatten nooit inhoud).
 */
export function formatteer(overtredingen) {
  return overtredingen.map((o) => `${o.pad}:${o.regel}  ${o.host}`)
}

function extensie(pad) {
  const i = pad.lastIndexOf('.')
  return i === -1 ? '' : pad.slice(i + 1).toLowerCase()
}

function isBinair(buffer, pad) {
  if (BINAIRE_EXTENSIES.has(extensie(pad))) return true
  // Zelfde heuristiek als git: een NUL-byte in het begin betekent binair.
  return buffer.subarray(0, 8000).includes(0)
}

function leesTekstbestanden(root, paden) {
  const bestanden = []
  for (const pad of paden) {
    const volledig = join(root, pad)
    if (!existsSync(volledig) || !statSync(volledig).isFile()) continue
    const buffer = readFileSync(volledig)
    if (isBinair(buffer, pad)) continue
    bestanden.push({ pad, inhoud: buffer.toString('utf8') })
  }
  return bestanden
}

/**
 * Bronbestanden: wat git volgt of zou volgen onder src/, packages/, public/, index.html en docs/*.html.
 * packages/ sinds #10: @binnenzak/core komt in de bundle, en de JSON Schema's en fixtures worden
 * gepubliceerd (CC BY 4.0). Ook een fixture mag geen echt extern domein bevatten.
 * Via git, zodat node_modules en dist vanzelf wegvallen; met --others zodat een nieuw,
 * nog niet toegevoegd bestand lokaal ook gescand wordt.
 */
// Een workspace is apps/<naam>, packages/<naam> of services/<naam>. Uitzonderingen gelden alleen
// op het root-niveau van een workspace (of van de repo), nooit dieper: zo kan een configbestand of
// een map test/ diep in een src/ niet ongemerkt aan de scan ontsnappen (ADR-0001).
const WS = '(?:(?:apps|packages|services)/[^/]+/)?'
const CONFIG = new RegExp(`^${WS}(?:vite|vitest|playwright)\\.config\\.[^/]+$`)
const SRC_TEST = new RegExp(`^${WS}src/test/`)

/** Hoort dit pad (relatief t.o.v. de repo) bij de bronscan? */
export function isBronPad(p) {
  // docs/ bevat markdown met links naar GitHub en leveranciers; die wordt niet uitgeleverd.
  // Alleen de HTML-pagina's (docs/seats.html) kunnen in een browser terechtkomen.
  if (p.startsWith('docs/')) return p.endsWith('.html')
  // Tests bevatten bewust kwaadaardige URL's en komen niet in de build.
  if (/(^|\/)[^/]*\.test\.[^/]+$/.test(p)) return false
  if (SRC_TEST.test(p)) return false
  // Build- en testconfiguratie en e2e-tests draaien in Node, niet in de browser.
  if (CONFIG.test(p) || /^apps\/[^/]+\/e2e\//.test(p)) return false
  return true
}

export function bronPaden(root = REPO_ROOT) {
  let uitvoer
  try {
    uitvoer = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'apps', 'packages', 'services', 'docs'],
      { cwd: root, encoding: 'utf8' },
    )
  } catch {
    throw new ConfigFout('git ls-files lukt niet; draai de guard in een git-checkout')
  }
  const paden = [...new Set(uitvoer.split('\0').filter(Boolean))]
  return paden.filter(isBronPad)
    .sort()
}

function walk(dir, root, uit) {
  for (const naam of readdirSync(dir)) {
    const volledig = join(dir, naam)
    const st = statSync(volledig)
    if (st.isDirectory()) walk(volledig, root, uit)
    else if (st.isFile()) uit.push(relative(root, volledig).split(sep).join('/'))
  }
  return uit
}

/**
 * Workspaces die naar een eigen dist/ bouwen in plaats van naar dist/ in de root. Sinds #108 is dat
 * er geen meer: de shell bouwt naar dist/, Gezinsplan naar dist/gezinsplan/ (U7, shell.md §9.7).
 * Een app die ooit apart bouwt, komt hier terug, zodat de guard haar build niet mist.
 */
export const EIGEN_DISTS = []

const isMap = (p) => existsSync(p) && statSync(p).isDirectory()

/** Alle bestanden in dist/. Elke tekstbestand telt, niet alleen bekende extensies: public/ wordt 1-op-1 gekopieerd. */
export function distPaden(root = REPO_ROOT) {
  const dist = join(root, 'dist')
  if (!isMap(dist)) {
    throw new ConfigFout('dist/ bestaat niet; draai eerst `npm run build`')
  }
  const paden = walk(dist, root, [])
  for (const ws of EIGEN_DISTS) {
    // Bestaat de workspace, dan is haar build verplicht: een vergeten build mag geen stille groene
    // guard geven (#106). Een checkout zonder die workspace (bv. een test) slaat ze over.
    if (!existsSync(join(root, ws, 'package.json'))) continue
    const eigen = join(root, ws, 'dist')
    if (!isMap(eigen)) throw new ConfigFout(`${ws}/dist/ bestaat niet; draai eerst \`npm run build\``)
    walk(eigen, root, paden)
  }
  return paden.sort()
}

// Bronnen die een CSP per pad mag noemen (ADR-0017). Zie ook valideerPaden in security-headers.mjs;
// bewust een tweede, eigen controle: de guard hangt niet af van code die hij bewaakt.
const PAD_CSP_TOEGELATEN = new Set(["'self'", "'none'"])

/**
 * Controleert het blok "paden" in hosting/security-headers.json (#108, ADR-0017): de CSP van
 * /sw.js (en elk ander pad) mag alleen 'self' en 'none' noemen. Waarom in de guard: die CSP geeft de
 * service worker connect-src 'self'. Een extra bron (een domein, een wildcard, data:, unsafe-*) zou
 * de worker een weg naar buiten geven, en dat mag alleen via een nieuwe ADR.
 * Geeft een lijst met fouten; zonder headersbestand (een checkout zonder hosting/) een lege lijst.
 */
export function controleerPadCsp(root = REPO_ROOT) {
  const pad = join(root, 'hosting', 'security-headers.json')
  if (!existsSync(pad)) return []
  let json
  try {
    json = JSON.parse(readFileSync(pad, 'utf8'))
  } catch {
    return ['hosting/security-headers.json is geen geldige JSON']
  }
  const fouten = []
  const paden = json?.paden
  if (paden === undefined) return []
  if (paden === null || typeof paden !== 'object' || Array.isArray(paden)) return ['hosting/security-headers.json: "paden" is geen object']
  for (const [p, blok] of Object.entries(paden)) {
    const csp = blok?.['Content-Security-Policy']
    if (typeof csp !== 'string') {
      fouten.push(`hosting/security-headers.json ${p}: CSP ontbreekt of is geen tekst`)
      continue
    }
    for (const deel of csp.split(';')) {
      const [directive, ...bronnen] = deel.trim().split(/\s+/).filter(Boolean)
      if (!directive) continue
      for (const b of bronnen) {
        if (!PAD_CSP_TOEGELATEN.has(b)) fouten.push(`hosting/security-headers.json ${p}: ${directive} is ruimer dan 'self' en 'none' (ADR-0017)`)
      }
    }
  }
  return fouten
}

function scan(paden, root, allowlist) {
  const bestanden = leesTekstbestanden(root, paden)
  return { bestanden: bestanden.map((b) => b.pad), overtredingen: scanBestanden(bestanden, allowlist) }
}

export function scanBronnen(root = REPO_ROOT, allowlist = laadAllowlist()) {
  return scan(bronPaden(root), root, allowlist)
}

export function scanDist(root = REPO_ROOT, allowlist = laadAllowlist()) {
  return scan(distPaden(root), root, allowlist)
}

/** Volledige run met exitcode, zonder process.exit, zodat de tests hem kunnen aanroepen. */
export function run({
  modus = 'bron',
  root = REPO_ROOT,
  allowlistPad = ALLOWLIST_PAD,
  log = (s) => console.log(s),
  fout = (s) => console.error(s),
} = {}) {
  try {
    const allowlist = laadAllowlist(allowlistPad)
    const { bestanden, overtredingen } = modus === 'dist' ? scanDist(root, allowlist) : scanBronnen(root, allowlist)
    if (modus === 'bron') {
      const cspFouten = controleerPadCsp(root)
      if (cspFouten.length > 0) {
        for (const regel of cspFouten) fout(regel)
        fout('privacy-guard: de CSP per pad is ruimer dan ADR-0017 toelaat.')
        return 1
      }
    }
    // Een scan die niets vindt, lijkt groen maar bewijst niets (bv. een verkeerde map).
    if (bestanden.length === 0) {
      fout(`privacy-guard: nul bestanden gescand (${modus}); dat is een configuratiefout`)
      return 2
    }
    if (overtredingen.length > 0) {
      for (const regel of formatteer(overtredingen)) fout(regel)
      fout(
        `privacy-guard: ${overtredingen.length} extern(e) domein(en) buiten de allowlist in ${bestanden.length} bestanden (${modus}).\n` +
          'Elk extern domein vraagt een bewuste beslissing (ADR-0001, ADR-0010). Zie README, "Een domein toevoegen aan de allowlist".',
      )
      return 1
    }
    log(`privacy-guard: ${bestanden.length} bestanden gescand (${modus}), geen externe domeinen buiten de allowlist.`)
    return 0
  } catch (e) {
    if (e instanceof ConfigFout) {
      fout(`privacy-guard: configuratiefout: ${e.message}`)
      return 2
    }
    // Onverwachte fout: niet als 'geslaagd' laten doorgaan, en geen stacktrace met inhoud.
    fout(`privacy-guard: onverwachte fout (${e?.name ?? 'Error'})`)
    return 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const onbekend = args.filter((a) => a !== '--dist')
  if (onbekend.length > 0) {
    console.error(`privacy-guard: onbekende optie(s): ${onbekend.join(' ')}`)
    process.exit(2)
  }
  process.exitCode = run({ modus: args.includes('--dist') ? 'dist' : 'bron' })
}
