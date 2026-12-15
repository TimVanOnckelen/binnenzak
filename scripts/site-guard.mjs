#!/usr/bin/env node
// Site-guard voor de publieke website binnenzak.be (#110, ADR-0014 punt 3, ADR-0001).
// Spec: docs/specs/website.md §8.
//
// Controleert drie dingen:
//   - de bron van apps/site/ (pagina's, gedeelde delen, src/ en public/);
//   - de build in apps/site/dist/ (wat echt online gaat, inclusief wat Vite of een dependency
//     eraan toevoegt);
//   - hosting/site-security-headers.json: niet ruimer dan de CSP van ADR-0014 (H1 tot H5).
//
//   node scripts/site-guard.mjs                 bron, build en headers (na `npm run build`)
//   node scripts/site-guard.mjs --zonder-build  alleen bron en headers (vóór de build, lokaal)
//
// Exitcodes: 0 = geen overtredingen, 1 = overtreding(en), 2 = configuratiefout of niets gescand.
//
// Uitvoer: alleen `pad:regel  code` en een samenvatting per code. Nooit de regel zelf, de waarde
// van een attribuut, een host of een e-mailadres: een CI-log is geen plek voor inhoud, namen of
// adressen (ADR-0001, CLAUDE.md), en een host noemen helpt een aanvaller meer dan de ontwikkelaar,
// die het bestand en de regel heeft.
//
// HTML wordt geparsed met jsdom (al een devDependency van de repo, geen nieuwe dependency).
// Waarom een parser en geen tekstscan: zo vallen de patronen voor trackers en opslag alleen op
// attributen, en mag /privacy.html in gewone tekst zeggen dat we "geen Google Analytics" en
// "geen cookies" gebruiken. jsdom voert niets uit en laadt niets: geen runScripts, geen
// resources (de standaard). Wat de HTML-parser weggooit (bv. een <frame> buiten een frameset,
// de inhoud van <template>) vangt een aanvullende scan op de ruwe tekst.
//
// Dit is een vangnet in CI, geen garantie. De echte grens in de browser is de CSP uit het
// headersbestand (script-src 'none', connect-src 'none', default-src 'none').

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { ConfigFout, parseCsp, valideerSecurityHeaders } from './security-headers.mjs'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = join(SCRIPT_DIR, '..')

/**
 * De CSP uit ADR-0014 punt 3, letterlijk. Een test (T9) controleert dat deze tekst in het
 * ADR-bestand staat, zodat een tikfout hier niet stil een ruimere referentie wordt.
 */
export const REFERENTIE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'"

/**
 * Bedragen op /prijzen.html (spec §3.5, Q-01, #33). Pas aanzetten in de PR die #33 sluit,
 * met de bedragen letterlijk uit dat issue.
 */
export const BEDRAGEN_TOEGELATEN = false

const SITE = 'apps/site'
const DIST = `${SITE}/dist`
const HEADERS_SITE = 'hosting/site-security-headers.json'
const HEADERS_APP = 'hosting/security-headers.json'

const BINAIR = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'pdf', 'gz', 'br'])

// --- Patronen ------------------------------------------------------------------------------

// S9. Bewust ook in bestandsnamen en attributen als "data-domain", omdat trackers zich zo
// configureren. Niet in gewone tekst (spec §8.2).
const TRACKERS = /gtag|googletagmanager|google-analytics|_paq|matomo|plausible|hotjar|clarity|fbq|umami|cloudflareinsights|segment\.|sendbeacon/i
// S10. Hoofdletterongevoelig: een attribuut of CSS-string hoeft niet te werken om verdacht te zijn.
const OPSLAG = /document\.cookie|localstorage|sessionstorage|indexeddb|caches\.|serviceworker/i

// Elementen die op zichzelf al verboden zijn, met hun code.
const VERBODEN_ELEMENTEN = new Map([
  ['form', 'S3'], ['input', 'S3'], ['textarea', 'S3'], ['select', 'S3'],
  ['iframe', 'S4'], ['frame', 'S4'], ['frameset', 'S4'], ['embed', 'S4'], ['object', 'S4'], ['portal', 'S4'], ['applet', 'S4'],
  ['script', 'S5'],
  ['style', 'S8'],
  ['base', 'S11'],
])
// Ruwe scan voor wat de HTML-parser weggooit of in een DocumentFragment stopt (<frame> in body,
// <template>-inhoud). Alleen openingstags: `<script` als tekst zou `&lt;script` zijn.
const RUWE_TAG = new RegExp(`<(${[...VERBODEN_ELEMENTEN.keys()].join('|')})(?=[\\s/>])`, 'gi')

// Attributen die iets laden (S1). href en xlink:href tellen op elk element behalve <a>: <link>,
// <use>, <image>, <area> en <base> laden of verwijzen buiten de pagina zonder dat de bezoeker
// klikt. <area> hoort hier volgens spec §8.2, ook al is het een link.
const LAADATTRIBUTEN = new Set([
  'src', 'srcset', 'imagesrcset', 'poster', 'data', 'href', 'xlink:href', 'background', 'action', 'longdesc',
  'manifest', 'codebase', 'archive', 'lowsrc', 'dynsrc', 'icon', 'profile', 'cite',
])
// S7: elk van deze laat de browser iets ophalen voor de bezoeker erom vraagt (of een
// manifest met eigen verwijzingen).
const VERBODEN_REL = new Set(['preconnect', 'dns-prefetch', 'prefetch', 'prerender', 'preload', 'modulepreload', 'manifest'])
const VERBODEN_HTTP_EQUIV = new Set(['refresh', 'set-cookie', 'content-security-policy', 'content-security-policy-report-only'])

// S13: een bedrag in welke vorm ook.
const BEDRAG = /€|&euro;|&#0*8364;|&#x0*20ac;|\bEUR\b/gi

/** URL zoals de browser ze leest: tabs en regeleinden eruit, witruimte rond weg. */
function normaliseerUrl(waarde) {
  // eslint-disable-next-line no-control-regex
  return waarde.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+|[\u0000- ]+$/g, '')
}
const SCHEMA = /^([a-z][a-z0-9+.-]*):/i
// `//host`, `\\host`, `/\host`: de WHATWG-parser leest elk als een andere host.
const PROTOCOL_RELATIEF = /^[/\\]{2}/

/** 'lokaal' | 'extern' | <schema in kleine letters> */
function soortUrl(waarde) {
  const v = normaliseerUrl(waarde)
  if (PROTOCOL_RELATIEF.test(v)) return 'extern'
  const m = SCHEMA.exec(v)
  if (!m) return 'lokaal'
  return m[1].toLowerCase()
}

// --- Regelnummers ---------------------------------------------------------------------------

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

// --- HTML en SVG ----------------------------------------------------------------------------

function controleerUrlAttribuut(el, naam, waarde, meld) {
  const tag = el.localName
  if (naam === 'srcset' || naam === 'imagesrcset') {
    for (const kandidaat of waarde.split(',')) {
      const url = kandidaat.trim().split(/\s+/)[0] ?? ''
      if (url && soortUrl(url) !== 'lokaal') meld('S1')
    }
    return
  }
  const soort = soortUrl(waarde)
  if (soort === 'javascript' || soort === 'vbscript') return meld('S6')
  if (tag === 'a' && (naam === 'href' || naam === 'xlink:href')) {
    // Een link die de bezoeker zelf volgt: alleen https of mailto naar ons eigen domein (spec §4.2, §6.4).
    if (soort === 'lokaal' || soort === 'https') return
    if (soort === 'mailto') {
      const adres = normaliseerUrl(waarde).slice('mailto:'.length).split('?')[0]
      if (!/^[a-z0-9._-]+@binnenzak\.be$/i.test(adres)) meld('S1')
      return
    }
    return meld('S1')
  }
  if (soort === 'lokaal') return
  // data:-afbeeldingen staan in img-src van de CSP (ADR-0014); al het andere laadt van buiten.
  if (soort === 'data' && (tag === 'img' || tag === 'image') && /^data:image\//i.test(normaliseerUrl(waarde))) return
  meld('S1')
}

function* alleElementen(root) {
  for (const el of root.querySelectorAll('*')) {
    yield el
    // De inhoud van <template> zit in een apart fragment dat querySelectorAll niet ziet.
    if (el.localName === 'template' && el.content) yield* alleElementen(el.content)
  }
}

function controleerHtml(pad, tekst, { pagina, bedragenToegelaten }) {
  const uit = []
  const dom = new JSDOM(tekst, { includeNodeLocations: true })
  const doc = dom.window.document
  const locatie = (node) => {
    try {
      return dom.nodeLocation(node)
    } catch {
      return null
    }
  }
  const regelVanEl = (el) => locatie(el)?.startLine ?? 1
  const regelVanAttr = (el, naam) => {
    const loc = locatie(el)
    return loc?.attrs?.[naam]?.startLine ?? loc?.startLine ?? 1
  }

  for (const el of alleElementen(doc)) {
    const tag = el.localName
    const elCode = VERBODEN_ELEMENTEN.get(tag)
    if (elCode) uit.push({ pad, regel: regelVanEl(el), code: elCode })

    if (tag === 'link') {
      const rel = (el.getAttribute('rel') ?? '').toLowerCase().split(/\s+/)
      if (rel.some((r) => VERBODEN_REL.has(r))) uit.push({ pad, regel: regelVanAttr(el, 'rel'), code: 'S7' })
    }
    if (tag === 'meta') {
      const equiv = (el.getAttribute('http-equiv') ?? '').trim().toLowerCase()
      if (VERBODEN_HTTP_EQUIV.has(equiv)) uit.push({ pad, regel: regelVanAttr(el, 'http-equiv'), code: 'S11' })
    }

    for (const attr of el.attributes) {
      const naam = attr.name.toLowerCase()
      const waarde = attr.value
      const meld = (code) => uit.push({ pad, regel: regelVanAttr(el, attr.name), code })
      if (naam.startsWith('on')) meld('S6')
      if (naam === 'style') meld('S8')
      if (naam === 'formaction') meld('S3')
      // ping stuurt bij elke klik een POST naar een adres: dat is een teller, ook naar de eigen host.
      if (naam === 'ping') meld('S9')
      if (TRACKERS.test(waarde)) meld('S9')
      if (OPSLAG.test(waarde)) meld('S10')
      if (LAADATTRIBUTEN.has(naam)) controleerUrlAttribuut(el, naam, waarde, meld)
      // Een javascript:-URL werkt ook buiten de bekende attributen (bv. in een eigen data-href die
      // later toch een link wordt). Altijd melden.
      else if (soortUrl(waarde) === 'javascript') meld('S6')
    }
  }

  const starts = regelStarts(tekst)
  for (const m of tekst.matchAll(RUWE_TAG)) {
    uit.push({ pad, regel: regelVan(starts, m.index), code: VERBODEN_ELEMENTEN.get(m[1].toLowerCase()) })
  }

  if (/(^|\/)prijzen\.html$/.test(pad) && !bedragenToegelaten) {
    for (const m of tekst.matchAll(BEDRAG)) uit.push({ pad, regel: regelVan(starts, m.index), code: 'S13' })
  }

  if (pagina) uit.push(...controleerSkelet(pad, doc, regelVanEl, regelVanAttr))
  return uit
}

/** S14: lang, sprongkoppeling als eerste link, precies één h1 (spec §4.3, §6.2). */
function controleerSkelet(pad, doc, regelVanEl, regelVanAttr) {
  const uit = []
  const html = doc.documentElement
  if (html.getAttribute('lang') !== 'nl-BE') uit.push({ pad, regel: regelVanEl(html), code: 'S14' })
  const eersteLink = doc.querySelector('a[href]')
  const doel = doc.getElementById('inhoud')
  if (!eersteLink || eersteLink.getAttribute('href') !== '#inhoud' || !doel) {
    uit.push({ pad, regel: eersteLink ? regelVanAttr(eersteLink, 'href') : regelVanEl(doc.body), code: 'S14' })
  }
  const h1 = doc.querySelectorAll('h1')
  if (h1.length === 0) uit.push({ pad, regel: regelVanEl(doc.body), code: 'S14' })
  for (const extra of [...h1].slice(1)) uit.push({ pad, regel: regelVanEl(extra), code: 'S14' })
  return uit
}

// --- CSS ------------------------------------------------------------------------------------

/** Commentaar vervangen door spaties, regeleinden behouden: commentaar laadt niets. */
function zonderCommentaar(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
}

function controleerCss(pad, tekst) {
  const uit = []
  const css = zonderCommentaar(tekst)
  const starts = regelStarts(css)
  const meld = (index, code) => uit.push({ pad, regel: regelVan(starts, index), code })
  const extern = (url) => {
    const soort = soortUrl(url)
    return soort !== 'lokaal' && soort !== 'data'
  }

  for (const m of css.matchAll(/url\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi)) {
    const url = m[2]
    if (soortUrl(url) === 'data') {
      // Een lettertype als data-URL blokkeert font-src 'self'; Vite mag niets inlinen (S12).
      // Alleen afbeeldingen mogen als data: (img-src 'self' data:).
      if (!/^data:image\//i.test(normaliseerUrl(url))) meld(m.index, 'S12')
    } else if (extern(url)) meld(m.index, 'S2')
  }
  for (const m of css.matchAll(/@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)/gi)) {
    if (extern(m[2])) meld(m.index, 'S2')
  }
  // Strings die een URL met host zijn (bv. image-set('https://…'), src: 'https://…').
  for (const m of css.matchAll(/(['"])((?:[a-z][a-z0-9+.-]*:)?[/\\]{2}[^'"]*)\1/gi)) {
    if (extern(m[2])) meld(m.index, 'S2')
  }
  for (const m of css.matchAll(new RegExp(TRACKERS.source, 'gi'))) meld(m.index, 'S9')
  for (const m of css.matchAll(new RegExp(OPSLAG.source, 'gi'))) meld(m.index, 'S10')
  return uit
}

// --- Andere tekstbestanden ------------------------------------------------------------------

function controleerTekst(pad, tekst) {
  const starts = regelStarts(tekst)
  const uit = []
  for (const m of tekst.matchAll(new RegExp(TRACKERS.source, 'gi'))) uit.push({ pad, regel: regelVan(starts, m.index), code: 'S9' })
  for (const m of tekst.matchAll(new RegExp(OPSLAG.source, 'gi'))) uit.push({ pad, regel: regelVan(starts, m.index), code: 'S10' })
  return uit
}

function extensie(pad) {
  const naam = pad.split('/').pop() ?? ''
  const i = naam.lastIndexOf('.')
  return i === -1 ? '' : naam.slice(i + 1).toLowerCase()
}

/**
 * Controleert één bestand. `inhoud` is null voor een binair bestand: dan telt alleen de naam.
 * Geeft [{pad, regel, code}], ontdubbeld per regel en code.
 */
export function controleerBestand(pad, inhoud, { pagina = false, bedragenToegelaten = BEDRAGEN_TOEGELATEN } = {}) {
  const uit = []
  const ext = extensie(pad)
  const naam = pad.split('/').pop() ?? ''
  // S6: de site heeft geen JavaScript. Een .js in de build betekent dat iets (een Vite-update,
  // een plugin, een vergeten import) code toevoegt die de CSP dan wel blokkeert, maar die er niet hoort.
  if (['js', 'mjs', 'cjs'].includes(ext)) uit.push({ pad, regel: 1, code: 'S6' })
  if (TRACKERS.test(naam)) uit.push({ pad, regel: 1, code: 'S9' })
  if (inhoud !== null) {
    if (ext === 'html' || ext === 'htm' || ext === 'svg') uit.push(...controleerHtml(pad, inhoud, { pagina: pagina && ext !== 'svg', bedragenToegelaten }))
    else if (ext === 'css') uit.push(...controleerCss(pad, inhoud))
    else uit.push(...controleerTekst(pad, inhoud))
  }
  const gezien = new Set()
  return uit
    .filter((o) => {
      const sleutel = `${o.regel} ${o.code}`
      if (gezien.has(sleutel)) return false
      gezien.add(sleutel)
      return true
    })
    .sort((a, b) => a.regel - b.regel || a.code.localeCompare(b.code, 'en', { numeric: true }))
}

// --- Headers (H1 tot H5) --------------------------------------------------------------------

// H4: headers die cookies zetten, de origin openzetten voor andere sites of de CSP vervangen.
// Link en Refresh erbij (strenger dan de spec): Link kan een preconnect of preload naar een
// andere host zetten, Refresh stuurt door zonder dat de HTML het toont.
const VERBODEN_HEADERS = /^(set-cookie|access-control-allow-.*|clear-site-data|content-security-policy-report-only|link|refresh)$/i
// H3: elk rapportage-eindpunt is extra verkeer naar een adres buiten de pagina.
const RAPPORT_HEADERS = /^(report-to|reporting-endpoints|nel)$/i
const ZES = ['Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy', 'Cross-Origin-Opener-Policy']

/**
 * Controleert de tekst van het headersbestand tegen ADR-0014. `app` is de geparste
 * hosting/security-headers.json (voor H5). Gooit ConfigFout bij ongeldige JSON of een
 * ongeldig schema: dat is geen overtreding maar een kapotte configuratie.
 */
export function controleerHeaders(pad, tekst, app) {
  let json
  try {
    json = JSON.parse(tekst)
  } catch {
    throw new ConfigFout(`${pad} is geen geldige JSON`)
  }
  const { headers } = valideerSecurityHeaders(json)
  const appHeaders = valideerSecurityHeaders(app).headers
  const starts = regelStarts(tekst)
  const regelVanSleutel = (sleutel) => {
    const i = tekst.indexOf(JSON.stringify(sleutel))
    return i === -1 ? 1 : regelVan(starts, i)
  }
  const uit = []
  const meld = (sleutel, code) => uit.push({ pad, regel: regelVanSleutel(sleutel), code })

  const referentie = parseCsp(REFERENTIE_CSP)
  const naamCsp = Object.keys(headers).find((n) => n.toLowerCase() === 'content-security-policy')
  if (!naamCsp) meld('headers', 'H1')
  else {
    let csp
    try {
      csp = parseCsp(headers[naamCsp])
    } catch {
      // Een dubbele directive: de browser gebruikt de eerste, de lezer ziet misschien de tweede.
      csp = null
      meld(naamCsp, 'H2')
    }
    if (csp) {
      for (const directive of referentie.keys()) if (!csp.has(directive)) meld(naamCsp, 'H1')
      for (const [directive, bronnen] of csp) {
        if (directive === 'report-uri' || directive === 'report-to') {
          meld(naamCsp, 'H3')
          continue
        }
        // Niet in ADR-0014: valt terug op default-src van de ADR, en dat is 'none'.
        const toegelaten = new Set((referentie.get(directive) ?? ["'none'"]).map((b) => b.toLowerCase()))
        toegelaten.add("'none'")
        const echt = bronnen.map((b) => b.toLowerCase())
        // Een directive zonder bronnen betekent 'none', maar alleen voor directives die de ADR kent;
        // een onbekende directive moet uitdrukkelijk 'none' zijn.
        if (echt.length === 0 && !referentie.has(directive)) meld(naamCsp, 'H2')
        else if (echt.some((b) => !toegelaten.has(b))) meld(naamCsp, 'H2')
      }
    }
  }

  for (const naam of Object.keys(headers)) {
    if (naam === naamCsp) continue
    if (RAPPORT_HEADERS.test(naam)) meld(naam, 'H3')
    else if (VERBODEN_HEADERS.test(naam)) meld(naam, 'H4')
    else if (!ZES.some((z) => z.toLowerCase() === naam.toLowerCase())) meld(naam, 'H4')
  }
  for (const naam of ZES) {
    const echt = Object.keys(headers).find((n) => n.toLowerCase() === naam.toLowerCase())
    if (!echt) meld('headers', 'H5')
    else if (headers[echt] !== appHeaders[naam]) meld(echt, 'H5')
  }

  const gezien = new Set()
  return uit.filter((o) => {
    const sleutel = `${o.regel} ${o.code}`
    if (gezien.has(sleutel)) return false
    gezien.add(sleutel)
    return true
  })
}

// --- Bestanden zoeken -----------------------------------------------------------------------

function walk(dir, root, uit, overslaan = () => false) {
  for (const naam of readdirSync(dir).sort()) {
    const volledig = join(dir, naam)
    const rel = relative(root, volledig).split(sep).join('/')
    if (overslaan(rel, naam)) continue
    const st = statSync(volledig)
    if (st.isDirectory()) walk(volledig, root, uit, overslaan)
    else if (st.isFile()) uit.push(rel)
  }
  return uit
}

const isMap = (p) => existsSync(p) && statSync(p).isDirectory()

/** Bronbestanden volgens spec §8.1. Tests en typedefinities gaan niet naar de browser. */
export function bronPaden(root = REPO_ROOT) {
  const site = join(root, SITE)
  if (!isMap(site)) return []
  const paden = readdirSync(site)
    .filter((n) => n.endsWith('.html') && statSync(join(site, n)).isFile())
    .sort()
    .map((n) => `${SITE}/${n}`)
  for (const sub of ['delen', 'src', 'public']) {
    const map = join(site, sub)
    if (isMap(map)) walk(map, root, paden, (_rel, naam) => naam === 'node_modules' || /\.test\.[^.]+$/.test(naam) || naam.endsWith('.d.ts'))
  }
  return paden
}

/** Een pagina is een HTML-bestand in de root van de site (of van de build), geen fragment. */
const isPagina = (pad) => new RegExp(`^(?:${SITE}|${DIST})/[^/]+\\.html$`).test(pad)

export function distPaden(root = REPO_ROOT) {
  const dist = join(root, DIST)
  if (!isMap(dist)) throw new ConfigFout(`${DIST}/ bestaat niet; draai eerst \`npm run build\``)
  const paden = walk(dist, root, [])
  if (paden.length === 0) throw new ConfigFout(`${DIST}/ is leeg`)
  return paden
}

function standaardLees(volledig) {
  return readFileSync(volledig)
}

function scanBestanden(root, paden, leesBestand) {
  const uit = []
  for (const pad of paden) {
    const buffer = leesBestand(join(root, pad))
    const binair = BINAIR.has(extensie(pad)) || buffer.subarray(0, 8000).includes(0)
    uit.push(...controleerBestand(pad, binair ? null : buffer.toString('utf8'), { pagina: isPagina(pad) }))
  }
  return uit
}

// --- Uitvoer --------------------------------------------------------------------------------

export function formatteer(overtredingen) {
  return overtredingen.map((o) => `${o.pad}:${o.regel}  ${o.code}`)
}

export function samenvatting(overtredingen, bestanden) {
  const perCode = new Map()
  for (const o of overtredingen) perCode.set(o.code, (perCode.get(o.code) ?? 0) + 1)
  const codes = [...perCode.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  return `site-guard: ${overtredingen.length} overtreding(en) in ${bestanden} bestanden (${codes.map((c) => `${c}: ${perCode.get(c)}`).join(', ')}). Zie docs/specs/website.md §8.2.`
}

/** Volledige run met exitcode, zonder process.exit, zodat de tests hem kunnen aanroepen. */
export function run({
  root = REPO_ROOT,
  onderdelen = ['bron', 'build', 'headers'],
  log = (s) => console.log(s),
  fout = (s) => console.error(s),
  leesBestand = standaardLees,
} = {}) {
  try {
    const overtredingen = []
    let aantal = 0
    if (onderdelen.includes('bron')) {
      const paden = bronPaden(root)
      // Een scan die niets vindt, lijkt groen maar bewijst niets (bv. een verkeerde map).
      if (paden.length === 0) throw new ConfigFout(`nul bronbestanden in ${SITE}/`)
      overtredingen.push(...scanBestanden(root, paden, leesBestand))
      aantal += paden.length
    }
    if (onderdelen.includes('build')) {
      const paden = distPaden(root)
      overtredingen.push(...scanBestanden(root, paden, leesBestand))
      aantal += paden.length
      // S15: elke pagina uit de bron staat in de build (spec §2 via pages.test.ts).
      for (const bron of bronPaden(root).filter((p) => new RegExp(`^${SITE}/[^/]+\\.html$`).test(p))) {
        const verwacht = `${DIST}/${bron.slice(SITE.length + 1)}`
        if (!paden.includes(verwacht)) overtredingen.push({ pad: verwacht, regel: 1, code: 'S15' })
      }
    }
    if (onderdelen.includes('headers')) {
      let tekst
      let app
      try {
        tekst = leesBestand(join(root, HEADERS_SITE)).toString('utf8')
        app = JSON.parse(leesBestand(join(root, HEADERS_APP)).toString('utf8'))
      } catch (e) {
        if (e instanceof SyntaxError) throw new ConfigFout(`${HEADERS_APP} is geen geldige JSON`)
        if (e?.code === 'ENOENT') throw new ConfigFout('headersbestand niet gevonden')
        throw e
      }
      overtredingen.push(...controleerHeaders(HEADERS_SITE, tekst, app))
      aantal += 1
    }
    if (overtredingen.length > 0) {
      for (const regel of formatteer(overtredingen)) fout(regel)
      fout(samenvatting(overtredingen, aantal))
      return 1
    }
    log(`site-guard: ${aantal} bestanden gecontroleerd (${onderdelen.join(', ')}), geen overtredingen.`)
    return 0
  } catch (e) {
    if (e instanceof ConfigFout) {
      fout(`site-guard: configuratiefout: ${e.message}`)
      return 2
    }
    // Geen stacktrace en geen boodschap: die kan een pad of inhoud bevatten.
    fout(`site-guard: onverwachte fout (${e?.name ?? 'Error'})`)
    return 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const onbekend = args.filter((a) => a !== '--zonder-build')
  if (onbekend.length > 0) {
    console.error('site-guard: onbekende optie(s); gebruik: node scripts/site-guard.mjs [--zonder-build]')
    process.exit(2)
  }
  process.exitCode = run({ onderdelen: args.includes('--zonder-build') ? ['bron', 'headers'] : ['bron', 'build', 'headers'] })
}
