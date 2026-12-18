import { expect, type BrowserContext, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from 'node:zlib'

/*
 * Netwerkbewaker voor de e2e van Signaleringsplan (#190, ADR-0001). Alleen fictieve gegevens.
 *
 * Een verzoek mag alleen naar de eigen origin (localhost), of naar een domein uit de CSP van
 * hosting/security-headers.json (Microsoft, Google en onze licentie-API). Elk verzoek naar buiten wordt
 * afgebroken: de tests praten nooit met een echte server. Via context.route('**'), zodat ook verzoeken
 * van workers en van andere tabbladen meetellen (page.route ziet die niet), en ook een verzoek dat de
 * CSP zou blokkeren, zodat de test niet op de CSP alleen steunt. Een protocol buiten http(s) naar
 * buiten is een overtreding.
 *
 * Naar de licentie-API gaat nooit inhoud van het plan. Waarom twee lagen:
 * 1. Een allowlist (de hoofdcontrole). Zoeken naar plantekst alleen geeft valse zekerheid: tekst kan
 *    gecodeerd (percent, form, JSON-escape, base64, hex, base32, een hash, versleuteld),
 *    gecomprimeerd of binair vertrekken, en een zoekfunctie ziet nooit elke codering. Daarom mag een
 *    verzoek naar de licentie-API alleen de vorm hebben die packages/license/src/fetch.ts vastlegt:
 *    POST /v1/token, geen query, geen fragment, geen body, en als enige header van de app
 *    `Authorization: Bearer <token>`, exact gelijk aan het token dat de test zelf uitgeeft
 *    (opties.verwachtToken). Een vormcontrole op "lijkt op een JWT" is niet genoeg: hex, base32 of
 *    versleutelde tekst in drie stukken met punten ertussen heeft dezelfde vorm. Tot #21 doet de app
 *    geen verzoek naar de licentie-API; zonder verwachtToken is elk verzoek daarheen een overtreding. De overige headers moeten van de browser zelf komen (zie
 *    controleerHeaders). Alles wat daarvan afwijkt, is een overtreding, ook zonder herkenbare plantekst.
 * 2. Een zoektocht naar plantekst in url, headers en body, na normalisatie (decodeURIComponent,
 *    URLSearchParams, JSON, \uXXXX-escapes, base64/base64url, gzip/deflate/brotli, Unicode NFC,
 *    witruimte en hoofdletters). Een vangnet voor wat binnen de allowlist blijft, zoals de inhoud van
 *    de JWT in Authorization; op zichzelf bewijst die zoektocht niets.
 */

export const TOEGESTANE_HOSTS = [
  'api.binnenzak.be',
  'graph.microsoft.com',
  'login.microsoftonline.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
]
/**
 * De zinnen van het voorbeeldplan (voorbeeld.* in nl-BE.json) en de fixturezinnen: wat de app aan
 * inhoud kan tonen zonder dat een gebruiker het typte. Staat een stuk hiervan in een verzoek naar de
 * licentie-API, dan is er inhoud onderweg. Korte woorden vallen af: die geven valse alarmen.
 */
export const FIXTURE_ZINNEN = ['binnenzak fixture zin één', 'vier losse woorden hier']
export function voorbeeldPlantekst(): string[] {
  const nl = JSON.parse(readFileSync(new URL('../src/i18n/nl-BE.json', import.meta.url), 'utf8')) as Record<string, string>
  const voorbeeld = Object.entries(nl)
    .filter(([k]) => k.startsWith('voorbeeld.') && k !== 'voorbeeld.melding')
    .map(([, w]) => w)
  return [...voorbeeld, ...FIXTURE_ZINNEN].filter((w) => w.length >= 6)
}

export const LICENTIE_HOST = 'api.binnenzak.be'
const EIGEN = new Set(['localhost', '127.0.0.1'])

/**
 * De enige verzoeken die een app naar de licentie-API mag doen. Bewust hier overgeschreven en niet
 * geïmporteerd uit @binnenzak/license: een wijziging daar moet ook hier zichtbaar en bewust gebeuren.
 * OPTIONS is de CORS-preflight die de browser zelf stuurt voor de header Authorization; die heeft
 * nooit een body.
 */
const LICENTIE_TOEGELATEN: readonly { method: string; path: string }[] = [
  { method: 'POST', path: '/v1/token' },
  { method: 'OPTIONS', path: '/v1/token' },
]

export interface Verzoek {
  method: string
  url: string
  /** Liefst uit `request.allHeaders()`: `headers()` laat beveiligingsgevoelige headers als Cookie weg. */
  headers: Record<string, string>
  body: Buffer | null
}

/**
 * Headers die de browser bij een navigatie zelf zet (user-agent, accept-language). Een script kan die
 * waarden bij fetch overschrijven (accept-language is zelfs CORS-safelisted), dus vergelijken we ze
 * met wat dezelfde browser zonder tussenkomst van de app stuurt.
 */
export type BrowserHeaders = Record<string, string>

/** De grens voor een Authorization-waarde: een opgeblazen waarde faalt ook als de test het token toelaat. */
const MAX_AUTHORIZATION = 8 * 1024

/**
 * Headernamen die we in een melding mogen noemen. Een onbekende naam kan zelf inhoud zijn (bv.
 * `x-testkind-fictief`), dus die verschijnt nooit in een log.
 */
const NOEMBARE_HEADERS = new Set([
  'accept',
  'accept-language',
  'access-control-request-headers',
  'access-control-request-method',
  'authorization',
  'cache-control',
  'content-length',
  'content-type',
  'cookie',
  'cookie2',
  'host',
  'origin',
  'pragma',
  'referer',
  'user-agent',
])

/** Grenzen, zodat een kwaadaardige of grote body de test niet laat vastlopen. */
const MAX_DIEPTE = 3
const MAX_VARIANTEN = 200
const MAX_DECOMPRESSIE = 1024 * 1024

const vergelijkbaar = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').toLowerCase()

function probeer<T>(f: () => T): T | undefined {
  try {
    return f()
  } catch {
    return undefined
  }
}

/** Alle strings (sleutels en waarden) uit een JSON-waarde, zodat escapes als \u00e9 weg zijn. */
function jsonStrings(waarde: unknown, uit: string[]) {
  if (typeof waarde === 'string') uit.push(waarde)
  else if (typeof waarde === 'number' || typeof waarde === 'boolean') uit.push(String(waarde))
  else if (Array.isArray(waarde)) for (const w of waarde) jsonStrings(w, uit)
  else if (waarde && typeof waarde === 'object')
    for (const [k, w] of Object.entries(waarde)) {
      uit.push(k)
      jsonStrings(w, uit)
    }
}

/** Decodeert gecomprimeerde bytes; onbekende of kapotte data geeft niets. */
function decomprimeer(bytes: Buffer): string[] {
  const opties = { maxOutputLength: MAX_DECOMPRESSIE }
  const uit: string[] = []
  for (const f of [gunzipSync, inflateSync, inflateRawSync, brotliDecompressSync]) {
    const r = probeer(() => f(bytes, opties))
    if (r && r.length > 0) uit.push(r.toString('utf8'), r.toString('latin1'), r.toString('utf16le'))
  }
  return uit
}

/**
 * Alle leesbare vormen van een tekst: de tekst zelf en wat er na het decoderen van gangbare
 * coderingen uitkomt, recursief (bv. base64 van percent-encoded JSON).
 */
export function varianten(tekst: string, bytes?: Buffer | null): string[] {
  const gezien = new Set<string>()
  const wachtrij: { t: string; d: number }[] = [{ t: tekst, d: 0 }]
  if (bytes && bytes.length > 0) {
    // Binaire bodies: als tekst in de gangbare tekencoderingen, en gedecomprimeerd.
    for (const t of [bytes.toString('utf8'), bytes.toString('latin1'), bytes.toString('utf16le'), ...decomprimeer(bytes)])
      wachtrij.push({ t, d: 0 })
  }
  while (wachtrij.length > 0 && gezien.size < MAX_VARIANTEN) {
    const { t, d } = wachtrij.shift()!
    if (gezien.has(t)) continue
    gezien.add(t)
    if (d >= MAX_DIEPTE) continue
    const volgende: string[] = []
    // Percent- en form-codering (ook in een volledige url).
    const pct = probeer(() => decodeURIComponent(t))
    if (pct !== undefined) volgende.push(pct)
    const form = probeer(() => decodeURIComponent(t.replace(/\+/g, ' ')))
    if (form !== undefined) volgende.push(form)
    for (const deel of t.split(/[?#]/)) {
      const params = probeer(() => [...new URLSearchParams(deel)].flat())
      if (params) volgende.push(params.join('\n'))
    }
    // JSON, en losse \uXXXX-escapes buiten geldige JSON.
    const json = probeer(() => JSON.parse(t) as unknown)
    if (json !== undefined) {
      const s: string[] = []
      jsonStrings(json, s)
      volgende.push(s.join('\n'))
    }
    if (/\\u[0-9a-f]{4}/i.test(t)) volgende.push(t.replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))))
    // base64 en base64url (ook de stukken van een JWT). Node aanvaardt beide alfabetten.
    for (const stuk of t.match(/[A-Za-z0-9+/_-]{8,}={0,2}/g) ?? []) {
      const b = Buffer.from(stuk, 'base64')
      if (b.length === 0) continue
      volgende.push(b.toString('utf8'), b.toString('latin1'), ...decomprimeer(b))
    }
    for (const v of volgende) if (!gezien.has(v)) wachtrij.push({ t: v, d: d + 1 })
  }
  return [...gezien]
}

/** Bevat het verzoek, in welke vorm ook, een stuk tekst uit het plan? */
function bevatPlantekst(v: Verzoek, plantekst: readonly string[]): boolean {
  const zoek = plantekst.map(vergelijkbaar).filter((t) => t.length > 0)
  if (zoek.length === 0) return false
  const bronnen = [
    ...varianten(v.url),
    ...Object.entries(v.headers).flatMap(([k, w]) => varianten(`${k}: ${w}`)),
    ...(v.body && v.body.length > 0 ? varianten('', v.body) : []),
  ].map(vergelijkbaar)
  return bronnen.some((b) => zoek.some((t) => b.includes(t)))
}

/** Is de waarde de origin van de app zelf (de testserver op localhost), zonder pad of iets anders? */
function isEigenOrigin(waarde: string): boolean {
  const u = probeer(() => new URL(waarde))
  return u !== undefined && u.origin === waarde && u.protocol === 'http:' && EIGEN.has(u.hostname)
}

/**
 * Allowlist voor de headers naar de licentie-API. Waarom per header een vaste waarde of vorm en niet
 * alleen een naam: een toegelaten naam met een vrije waarde is evengoed een kanaal voor inhoud.
 * - Van de app: alleen `authorization` (POST), exact `Bearer <verwacht token>`.
 * - Van de browser, die een script niet kan zetten (forbidden header names): `origin` (de eigen
 *   origin), `host` (de licentie-API), `content-length` (alleen 0), `sec-*`, en bij de preflight
 *   `access-control-request-method: POST` en `access-control-request-headers: authorization`.
 * - Van de browser, maar door een script te overschrijven: `accept` (alleen `*`/`*`), `user-agent` en
 *   `accept-language` (gelijk aan wat de browser bij de navigatie stuurde), `cache-control` en
 *   `pragma` (alleen `no-cache`, door `cache: 'no-store'`).
 * Al de rest is een overtreding, ook `cookie` (fetch.ts gebruikt `credentials: 'omit'`) en `referer`
 * (Referrer-Policy no-referrer; een url kan inhoud bevatten).
 */
function controleerHeaders(methode: string, headers: Record<string, string>, browser: BrowserHeaders, verwachtToken?: string): string[] {
  const uit: string[] = []
  const fout = (naam: string, reden: string) =>
    uit.push(`licentie-API: header ${NOEMBARE_HEADERS.has(naam) ? naam : '(eigen header)'} ${reden}`)
  const preflight = methode === 'OPTIONS'
  for (const [ruweNaam, waarde] of Object.entries(headers)) {
    const naam = ruweNaam.toLowerCase()
    if (naam.startsWith('sec-')) continue
    switch (naam) {
      case 'authorization':
        if (preflight) fout(naam, 'in de preflight')
        else if (verwachtToken === undefined || waarde.length > MAX_AUTHORIZATION || waarde !== `Bearer ${verwachtToken}`)
          fout(naam, 'is niet het verwachte token')
        break
      case 'origin':
        if (!isEigenOrigin(waarde)) fout(naam, 'is niet de eigen origin')
        break
      case 'host':
        if (waarde !== LICENTIE_HOST) fout(naam, 'is niet de licentie-API')
        break
      case 'content-length':
        if (waarde !== '0') fout(naam, 'is niet 0')
        break
      case 'accept':
        if (waarde !== '*/*') fout(naam, 'heeft een andere waarde dan */*')
        break
      case 'cache-control':
      case 'pragma':
        if (waarde !== 'no-cache') fout(naam, 'heeft een andere waarde dan no-cache')
        break
      case 'user-agent':
      case 'accept-language':
        if (browser[naam] === undefined || waarde !== browser[naam]) fout(naam, 'wijkt af van de browser')
        break
      case 'access-control-request-method':
        if (!preflight || waarde.toUpperCase() !== 'POST') fout(naam, 'is niet toegelaten')
        break
      case 'access-control-request-headers':
        if (!preflight || waarde.toLowerCase() !== 'authorization') fout(naam, 'is niet toegelaten')
        break
      default:
        fout(naam, 'staat niet op de allowlist')
    }
  }
  return uit
}

/**
 * Controleert één verzoek naar de licentie-API. Geeft de overtredingen terug (leeg = in orde). De
 * meldingen noemen nooit een pad, een waarde of een onbekende headernaam: ook een testlog bevat
 * geen plantekst.
 *
 * `browser`: de headers van een navigatie in dezelfde browser (zie BrowserHeaders). Zonder die
 * referentie is elke `user-agent` of `accept-language` een overtreding: niet te controleren telt als fout.
 */
export function controleerLicentieVerzoek(
  v: Verzoek,
  plantekst: readonly string[] = [],
  browser: BrowserHeaders = {},
  verwachtToken?: string,
): string[] {
  const url = new URL(v.url)
  const methode = v.method.toUpperCase()
  const uit: string[] = []
  if (!LICENTIE_TOEGELATEN.some((t) => t.method === methode && t.path === url.pathname))
    uit.push('licentie-API: methode of pad staat niet op de allowlist')
  if (url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '')
    uit.push('licentie-API: extra gegevens in de url')
  if (v.body && v.body.length > 0) uit.push('licentie-API: body in het verzoek')
  uit.push(...controleerHeaders(methode, v.headers, browser, verwachtToken))
  if (bevatPlantekst(v, plantekst)) uit.push('plantekst naar de licentie-API')
  return uit
}

export interface BewaakOpties {
  /** Het token dat de test zelf uitgeeft. Zonder: elk verzoek naar de licentie-API is een overtreding (tot #21). */
  verwachtToken?: string
}

/**
 * Bewaakt het netwerk van de hele context: alle tabbladen en workers. `plantekstTest`: de voornaam en
 * andere tekst uit het plan van de test; de zinnen van het voorbeeldplan en de fixture komen er altijd bij.
 */
export async function bewaakNetwerk(doel: Page | BrowserContext, plantekstTest: readonly string[] = [], opties: BewaakOpties = {}) {
  const context = 'newPage' in doel ? doel : doel.context()
  const plantekst = [...plantekstTest, ...voorbeeldPlantekst()]
  const overtredingen: string[] = []
  // De headers van de eerste navigatie naar de app: die zet de browser zonder de app (zie BrowserHeaders).
  let browser: BrowserHeaders | undefined
  /** true: het verzoek gaat naar buiten en wordt afgebroken; false: eigen origin, mag door. */
  const bekijk = async (v: Verzoek) => {
    const url = new URL(v.url)
    if (!url.protocol.startsWith('http')) {
      // Alleen eigen schema's van de browser zelf zijn geen verkeer naar buiten.
      if (['data:', 'blob:', 'about:'].includes(url.protocol)) return false
      overtredingen.push(`protocol buiten http(s): ${url.protocol}`)
      return true
    }
    if (EIGEN.has(url.hostname)) return false
    if (!TOEGESTANE_HOSTS.includes(url.hostname)) {
      overtredingen.push(`domein buiten de lijst: ${url.host}`)
      return true
    }
    if (url.hostname === LICENTIE_HOST) {
      if (opties.verwachtToken === undefined) overtredingen.push('licentie-API: verzoek terwijl de app er geen hoort te doen')
      overtredingen.push(...controleerLicentieVerzoek(v, plantekst, browser ?? {}, opties.verwachtToken))
      // Een afgebroken verzoek komt nooit aan de netwerklaag, waar de browser de cookies toevoegt:
      // allHeaders() toont ze dan niet. Daarom ook de cookiejar zelf. Wat er ligt voor de
      // licentie-API, zou met een andere `credentials` meegaan, en de app zet er nooit een.
      if ((await context.cookies(v.url)).length > 0) overtredingen.push('licentie-API: cookie in de browser voor dit domein')
    }
    return true
  }
  // context.route en niet page.route: ook verzoeken van workers en van nieuwe tabbladen.
  await context.route('**/*', async (route) => {
    const r = route.request()
    // allHeaders en niet headers: die laatste laat beveiligingsgevoelige headers als Cookie weg.
    const headers = await r.allHeaders()
    if (browser === undefined && r.isNavigationRequest() && EIGEN.has(new URL(r.url()).hostname)) browser = { ...headers }
    // postDataBuffer en niet postData: die laatste geeft null of verminkte tekst bij binaire data.
    const v: Verzoek = { method: r.method(), url: r.url(), headers, body: r.postDataBuffer() }
    return (await bekijk(v)) ? route.abort() : route.continue()
  })
  // route ziet geen WebSockets. Niemand (ook de licentie-API niet) gebruikt er een, dus elke
  // WebSocket naar buiten is een overtreding.
  await context.routeWebSocket(/.*/, (ws) => {
    const url = new URL(ws.url())
    if (EIGEN.has(url.hostname)) {
      ws.connectToServer()
      return
    }
    overtredingen.push(`websocket naar buiten: ${url.host}`)
    void ws.close()
  })
  // De CSP breekt een verzoek naar een niet-toegelaten domein af vóór route het ziet. Een
  // securitypolicyviolation-gebeurtenis vangt elke blokkade (connect, img, frame, worker, ...) in elke
  // browser, zonder te steunen op consoletekst. De melding bevat alleen de richtlijn en het host van
  // het geblokkeerde adres, nooit een pad of query.
  await context.exposeBinding('__binnenzakCsp', (_bron, richtlijn: string, geblokkeerd: string) => {
    overtredingen.push(`geblokkeerd door de CSP: ${richtlijn} (${geblokkeerd})`)
  })
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      let geblokkeerd = e.blockedURI
      try {
        geblokkeerd = new URL(e.blockedURI).host || e.blockedURI
      } catch {
        // inline, eval, data, ...: het trefwoord zelf
      }
      void (window as unknown as { __binnenzakCsp: (r: string, g: string) => Promise<void> }).__binnenzakCsp(
        e.effectiveDirective,
        geblokkeerd.slice(0, 100),
      )
    })
  })
  return {
    overtredingen: () => [...overtredingen],
    geenOvertredingen: () => expect(overtredingen).toEqual([]),
  }
}
