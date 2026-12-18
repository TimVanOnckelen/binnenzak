import { expect, type Page } from '@playwright/test'
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from 'node:zlib'

/*
 * Netwerkbewaker voor de e2e van Signaleringsplan (#190, ADR-0001). Alleen fictieve gegevens.
 *
 * Een verzoek mag alleen naar de eigen origin (localhost), of naar een domein uit de CSP van
 * hosting/security-headers.json (Microsoft, Google en onze licentie-API). Elk verzoek naar buiten wordt
 * afgebroken: de tests praten nooit met een echte server. Via page.route('**'): ook een verzoek dat de
 * CSP zou blokkeren, telt mee, zodat de test niet op de CSP alleen steunt.
 *
 * Naar de licentie-API gaat nooit inhoud van het plan. Waarom twee lagen:
 * 1. Een allowlist (de hoofdcontrole). Zoeken naar plantekst alleen geeft valse zekerheid: tekst kan
 *    gecodeerd (percent, form, JSON-escape, base64), gecomprimeerd of binair vertrekken, en een
 *    zoekfunctie ziet nooit elke codering. Daarom mag een verzoek naar de licentie-API alleen de vorm
 *    hebben die packages/license/src/fetch.ts vastlegt: POST /v1/token, geen query, geen fragment,
 *    geen body. Alles wat daarvan afwijkt, is een overtreding, ook zonder herkenbare plantekst.
 * 2. Een zoektocht naar plantekst in url, headers en body, na normalisatie (decodeURIComponent,
 *    URLSearchParams, JSON, \uXXXX-escapes, base64/base64url, gzip/deflate/brotli, Unicode NFC,
 *    witruimte en hoofdletters). Die vangt vooral de headers (bv. een eigen header of de query van
 *    een toegelaten pad), waar de allowlist niet op inhoud kijkt.
 */

export const TOEGESTANE_HOSTS = [
  'api.binnenzak.be',
  'graph.microsoft.com',
  'login.microsoftonline.com',
  'www.googleapis.com',
  'oauth2.googleapis.com',
]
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
  headers: Record<string, string>
  body: Buffer | null
}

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

/**
 * Controleert één verzoek naar de licentie-API. Geeft de overtredingen terug (leeg = in orde). De
 * meldingen noemen alleen methode en pad, nooit de inhoud: ook een testlog bevat geen plantekst.
 */
export function controleerLicentieVerzoek(v: Verzoek, plantekst: readonly string[] = []): string[] {
  const url = new URL(v.url)
  const methode = v.method.toUpperCase()
  const uit: string[] = []
  if (!LICENTIE_TOEGELATEN.some((t) => t.method === methode && t.path === url.pathname))
    uit.push(`licentie-API: ${methode} ${url.pathname} staat niet op de allowlist`)
  if (url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '')
    uit.push(`licentie-API: extra gegevens in de url (${url.pathname})`)
  if (v.body && v.body.length > 0) uit.push(`licentie-API: body in het verzoek (${url.pathname})`)
  if (bevatPlantekst(v, plantekst)) uit.push(`plantekst naar de licentie-API (${url.pathname})`)
  return uit
}

export async function bewaakNetwerk(page: Page, plantekst: readonly string[] = []) {
  const overtredingen: string[] = []
  /** true: het verzoek gaat naar buiten en wordt afgebroken; false: eigen origin, mag door. */
  const bekijk = (v: Verzoek) => {
    const url = new URL(v.url)
    if (!url.protocol.startsWith('http') || EIGEN.has(url.hostname)) return false
    if (!TOEGESTANE_HOSTS.includes(url.hostname)) {
      overtredingen.push(`domein buiten de lijst: ${url.host}`)
      return true
    }
    if (url.hostname === LICENTIE_HOST) overtredingen.push(...controleerLicentieVerzoek(v, plantekst))
    return true
  }
  await page.route('**/*', (route) => {
    const r = route.request()
    // postDataBuffer en niet postData: die laatste geeft null of verminkte tekst bij binaire data.
    const v: Verzoek = { method: r.method(), url: r.url(), headers: r.headers(), body: r.postDataBuffer() }
    return bekijk(v) ? route.abort() : route.continue()
  })
  // page.route ziet geen WebSockets. Niemand (ook de licentie-API niet) gebruikt er een, dus elke
  // WebSocket naar buiten is een overtreding.
  await page.routeWebSocket(/.*/, (ws) => {
    const url = new URL(ws.url())
    if (EIGEN.has(url.hostname)) {
      ws.connectToServer()
      return
    }
    overtredingen.push(`websocket naar buiten: ${url.host}`)
    void ws.close()
  })
  // De CSP breekt een verzoek naar een niet-toegelaten domein af vóór page.route het ziet. De melding
  // in de console telt daarom ook als overtreding (Chromium: "Content Security Policy", WebKit: "Refused to").
  page.on('console', (m) => {
    const t = m.text()
    if (/Content Security Policy|Refused to (connect|load)/i.test(t)) overtredingen.push(`geblokkeerd door de CSP: ${t.slice(0, 200)}`)
  })
  return {
    overtredingen: () => [...overtredingen],
    geenOvertredingen: () => expect(overtredingen).toEqual([]),
  }
}
