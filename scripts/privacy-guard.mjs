#!/usr/bin/env node
// Privacy-guard (ADR-0001, architectuur §8.6, issue #6).
//
// Faalt als er in de broncode of in de build een extern domein opduikt dat niet op de
// allowlist (scripts/privacy-allowlist.json) staat. Dit is een vangnet in CI, geen garantie:
// een URL die pas in runtime wordt opgebouwd, ziet een tekstscan niet. De echte garantie is
// de CSP in de hosting-headers (#2, B-05).
//
//   node scripts/privacy-guard.mjs          bronbestanden (apps/, packages/, services/, docs/*.html)
//   node scripts/privacy-guard.mjs --dist   build-output (dist/, met dist/signaleringsplan/, en apps/shell/dist/), na `npm run build`
//
// In de bronmodus controleert de guard ook dat de gedeelde packages en Signaleringsplan geen
// netwerkcode bevatten (#172, #177, zie NETWERK_PAKKETTEN).
//
// Exitcodes: 0 = geen overtredingen, 1 = overtreding(en), 2 = configuratiefout of niets gescand.
//
// De domeinscan is bewust zonder dependencies: de guard moet zelf niet afhangen van code die hij
// bewaakt. Alleen de netwerkcheck laadt `typescript` (een devDependency die nooit in de bundle
// komt), en pas wanneer hij draait: met een parser in plaats van een regex geeft commentaar
// zoals in packages/core/src/devicePolicy.ts geen vals alarm, en een identifier in code wel.

import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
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
 * Workspaces die (nog) naar een eigen dist/ bouwen in plaats van naar dist/ in de root. De shell
 * (#106) bouwt naar haar eigen dist tot #108 de deploy samenvoegt; dan verhuist ze naar dist/ en
 * valt deze regel weg.
 */
export const EIGEN_DISTS = ['apps/shell']

/**
 * Workspaces die naar een submap van dist/ bouwen (#179). De scan van dist/ dekt ze al; deze lijst
 * maakt hun map verplicht. Waarom: Gezinsplan bouwt tot #108 naar dist/ met emptyOutDir. Bouwt
 * iemand die app apart, of verandert de volgorde van de workspace-builds, dan verdwijnt
 * dist/signaleringsplan/ stil. Een guard die dan groen blijft, bewijst niets over wat er online gaat.
 */
export const DIST_SUBMAPPEN = [{ workspace: 'apps/signaleringsplan', map: 'dist/signaleringsplan' }]

const isMap = (p) => existsSync(p) && statSync(p).isDirectory()

/** Alle bestanden in dist/. Elke tekstbestand telt, niet alleen bekende extensies: public/ wordt 1-op-1 gekopieerd. */
export function distPaden(root = REPO_ROOT) {
  const dist = join(root, 'dist')
  if (!isMap(dist)) {
    throw new ConfigFout('dist/ bestaat niet; draai eerst `npm run build`')
  }
  for (const { workspace, map } of DIST_SUBMAPPEN) {
    if (!existsSync(join(root, workspace, 'package.json'))) continue
    if (!isMap(join(root, map))) throw new ConfigFout(`${map}/ bestaat niet; draai eerst \`npm run build\` (bouw ${workspace} na de app die dist/ leegmaakt)`)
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

/*
 * Netwerkcode in de gedeelde packages (#172, ADR-0001).
 *
 * Waarom: sinds #172 staan opslag, versleuteling en ontgrendelen in packages/core, connectors en
 * ui. Die code leest en schrijft de inhoud van plannen en de sleutels. Een verzoek vanuit die
 * code kan dus inhoud lekken, en dat zie je in een review van een app niet. De CSP blijft de echte
 * grens; dit is een vangnet in CI, naast de ESLint-regel in eslint.config.js.
 *
 * Geweigerd in code (niet in commentaar of strings):
 * - de identifiers in NETWERK_NAMEN, ook als eigenschap (`navigator.sendBeacon`, `window.fetch`,
 *   `navigator.serviceWorker.register`), als letterlijke index (`globalThis['fetch']`) of als vaste
 *   string in een aanroep (`Reflect.get(globalThis, 'fetch')`);
 * - `new Image()`: een afbeelding laden is een GET naar een vrij te kiezen URL, met de inhoud in
 *   de query. Alleen als constructor, zodat een type of variabele met die naam niet telt;
 * - `window.open` (ook via globalThis of self): opent een URL, met de inhoud in de query;
 * - in JSX van een gewoon HTML-element een dynamische URL in src, srcSet, href, xlinkHref,
 *   action, formAction of poster. Een vaste tekst (`href="#inhoud"`) mag. Een eigen component
 *   (hoofdletter) telt niet: die rendert zelf weer HTML, en daar kijkt deze check;
 * - `import()` met een URL, of met iets anders dan een vaste string (dan kunnen we het niet
 *   beoordelen, dus laten we het niet door).
 * Bewust geaccepteerde blinde vlekken: een naam die pas in runtime ontstaat (`g['fe' + 'tch']`),
 * navigatie via `location` (de app navigeert zelf naar haar eindscherm), en DOM-API's zoals
 * `el.setAttribute('src', u)`. De CSP blijft daarvoor de grens.
 */
/*
 * Signaleringsplan (#177) valt er ook onder: de app stelt haar opslag samen uit core en connectors
 * en doet zelf geen verzoek. Het enige verzoek van de app is het token-verzoek naar de licentie-API
 * (POST zonder body, alleen het SSO-token), en dat staat in @binnenzak/license (fetchLicenseToken,
 * via @binnenzak/ui; ADR-0005, #187), niet in de app. Zo kan een verzoek met inhoud er niet stil
 * bijkomen. Komen de connectors naar Microsoft (#22, #23), dan zitten die in packages/connectors,
 * niet in de app. Gezinsplan valt er (nog) niet onder: die app heeft eigen code die eerst nagekeken
 * moet worden.
 */
export const NETWERK_PAKKETTEN = [
  'packages/core/src/',
  'packages/connectors/src/',
  'packages/ui/src/',
  'packages/export/src/',
  'packages/richtext/src/',
  'apps/signaleringsplan/src/',
]
export const NETWERK_NAMEN = new Set([
  'fetch',
  'fetchLater',
  'XMLHttpRequest',
  'WebSocket',
  'WebTransport',
  'EventSource',
  'sendBeacon',
  'RTCPeerConnection',
  'webkitRTCPeerConnection',
  'Worker',
  'SharedWorker',
  'importScripts',
  'serviceWorker',
])
/** Objecten waarop `open` een URL opent (window.open). `dialog.open` of `store.open` tellen niet. */
const VENSTER_OBJECTEN = new Set(['window', 'globalThis', 'self'])
/** JSX-attributen van een HTML-element die een URL laden of ernaartoe sturen. */
const URL_ATTRIBUTEN = new Set(['src', 'srcSet', 'href', 'xlinkHref', 'action', 'formAction', 'poster'])
/**
 * Uitzonderingen per exact pad (pad -> reden), alleen met een eigen review. Waarom exacte paden en
 * geen regex op de bestandsnaam: een nieuw `contract.ts` of `testkit.ts` elders in een package zou
 * anders stil overgeslagen worden (reviewbevinding #172). ESLint (eslint.config.js) sluit dezelfde
 * twee paden uit, zodat beide vangnetten dezelfde bestanden controleren. Wanneer connectors echte
 * netwerkcode krijgt (M365, #21), komt dat ene bestand hier, met de reden.
 */
export const NETWERK_UITZONDERINGEN = new Map([
  [
    'packages/core/src/testkit.ts',
    'Testhulp (Ajv, fake-indexeddb): alleen in tests, ESLint verbiedt de import in productiecode en het zit niet in de publieke export.',
  ],
  [
    'packages/connectors/src/contract.ts',
    'Contractsuite van de connectors (vitest): alleen in tests, ESLint verbiedt de import in productiecode en het zit niet in de publieke export.',
  ],
])

/** Valt dit pad (relatief t.o.v. de repo) onder de netwerkcheck? */
export function isNetwerkPad(p) {
  if (!NETWERK_PAKKETTEN.some((map) => p.startsWith(map))) return false
  if (!/\.(?:[cm]?[jt]s|tsx|jsx)$/.test(p)) return false
  // Tests komen nooit in de bundle (eslint.config.js, vite): `*.test.*` op elk pad.
  if (/(^|\/)[^/]*\.test\.[^/]+$/.test(p)) return false
  return !NETWERK_UITZONDERINGEN.has(p)
}

let ts
function laadTypescript() {
  if (ts) return ts
  try {
    ts = createRequire(import.meta.url)('typescript')
  } catch {
    throw new ConfigFout('typescript ontbreekt; draai eerst `npm ci`')
  }
  return ts
}

const URL_SPECIFIER = /^(?:[a-z][a-z0-9+.-]*:|[/\\]{2})/i

/** Netwerkcode in één bronbestand: [{regel, wat}]. Pure functie (op de parser na). */
export function vindNetwerkcode(tekst, pad = 'bron.tsx') {
  const t = laadTypescript()
  const kind = /\.tsx$|\.jsx$/.test(pad) ? t.ScriptKind.TSX : /\.[cm]?js$/.test(pad) ? t.ScriptKind.JS : t.ScriptKind.TS
  const bron = t.createSourceFile(pad, tekst, t.ScriptTarget.Latest, true, kind)
  const treffers = []
  const meld = (node, wat) => treffers.push({ regel: bron.getLineAndCharacterOfPosition(node.getStart(bron)).line + 1, wat })
  const isVasteString = (n) => t.isStringLiteral(n) || t.isNoSubstitutionTemplateLiteral(n)
  /** De naam die een eigenschapstoegang leest: `a.b` of `a['b']`, anders null. */
  const eigenschap = (n) =>
    t.isPropertyAccessExpression(n) ? n.name.text : t.isElementAccessExpression(n) && isVasteString(n.argumentExpression) ? n.argumentExpression.text : null
  const isVenster = (n) => t.isIdentifier(n) && VENSTER_OBJECTEN.has(n.text)
  const bezoek = (node) => {
    if ((t.isIdentifier(node) || t.isPrivateIdentifier(node)) && NETWERK_NAMEN.has(node.text)) meld(node, node.text)
    else if (t.isElementAccessExpression(node) && isVasteString(node.argumentExpression) && NETWERK_NAMEN.has(node.argumentExpression.text)) {
      meld(node, node.argumentExpression.text)
    } else if (t.isCallExpression(node) && node.expression.kind === t.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments
      if (!arg || !isVasteString(arg)) meld(node, 'import() zonder vaste module')
      else if (URL_SPECIFIER.test(arg.text.trim())) meld(node, 'import() van een URL')
    } else if (t.isNewExpression(node) && (t.isIdentifier(node.expression) ? node.expression.text : eigenschap(node.expression)) === 'Image') {
      meld(node, 'new Image()')
    } else if ((t.isPropertyAccessExpression(node) || t.isElementAccessExpression(node)) && isVenster(node.expression) && eigenschap(node) === 'open') {
      meld(node, 'window.open')
    } else if (t.isJsxAttribute(node) && t.isIdentifier(node.name) && URL_ATTRIBUTEN.has(node.name.text)) {
      const element = node.parent.parent
      const tag = t.isIdentifier(element.tagName) ? element.tagName.text : ''
      const waarde = node.initializer
      const vast = !waarde || t.isStringLiteral(waarde) || (t.isJsxExpression(waarde) && waarde.expression && isVasteString(waarde.expression))
      if (/^[a-z]/.test(tag) && !vast) meld(node, `dynamische ${node.name.text}`)
    }
    // Een netwerknaam als vaste string in een aanroep: `Reflect.get(globalThis, 'fetch')`,
    // `Object.getOwnPropertyDescriptor(window, 'fetch')`. Los van de takken hierboven: het kan
    // samen met een andere treffer voorkomen.
    if (t.isCallExpression(node)) {
      for (const arg of node.arguments) if (isVasteString(arg) && NETWERK_NAMEN.has(arg.text)) meld(arg, arg.text)
    }
    t.forEachChild(node, bezoek)
  }
  bezoek(bron)
  return treffers
}

/** Scant bestanden in het geheugen op netwerkcode: [{pad, inhoud}] -> [{pad, regel, wat}]. */
export function scanNetwerkcode(bestanden) {
  const overtredingen = []
  for (const { pad, inhoud } of bestanden) {
    for (const { regel, wat } of vindNetwerkcode(inhoud, pad)) overtredingen.push({ pad, regel, wat })
  }
  return overtredingen
}

/** De netwerkcheck op de echte bron: de packages uit NETWERK_PAKKETTEN. */
export function scanNetwerkBronnen(root = REPO_ROOT, paden = bronPaden(root)) {
  const bestanden = leesTekstbestanden(root, paden.filter(isNetwerkPad))
  return { bestanden: bestanden.map((b) => b.pad), overtredingen: scanNetwerkcode(bestanden) }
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
    if (modus === 'dist') return 0
    const netwerk = scanNetwerkBronnen(root)
    // Ook hier: nul bestanden is een configuratiefout (verkeerde map), geen groen licht.
    if (netwerk.bestanden.length === 0) {
      fout('privacy-guard: nul bestanden gescand (netwerkcode); dat is een configuratiefout')
      return 2
    }
    if (netwerk.overtredingen.length > 0) {
      for (const o of netwerk.overtredingen) fout(`${o.pad}:${o.regel}  ${o.wat}`)
      fout(
        `privacy-guard: ${netwerk.overtredingen.length} keer netwerkcode in de gedeelde packages (${netwerk.bestanden.length} bestanden).\n` +
          'De packages bewaren en versleutelen inhoud en hebben geen netwerkcode (#172, ADR-0001). Een uitzondering vraagt een eigen review (NETWERK_UITZONDERINGEN).',
      )
      return 1
    }
    log(`privacy-guard: ${netwerk.bestanden.length} bestanden van de packages en Signaleringsplan gescand, geen netwerkcode.`)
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
