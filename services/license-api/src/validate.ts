/*
 * Strikte validatie van requests (#18, spec licentie-API §2, S1–S10).
 *
 * Waarom handgeschreven en geen ajv in de runtime: ajv compileert schema's met `new Function`,
 * en het is niet zeker dat Bunny Edge Scripting dat toelaat (spec open vraag 6). De vorm van de
 * requests is bovendien zo klein (geen body of `{}`, twee queryparameters) dat een whitelist
 * eenvoudiger te reviewen is dan een gegenereerde validator. De tests houden deze code gelijk met
 * openapi.yaml (S11–S13).
 *
 * Alles wat niet expliciet toegelaten is, wordt geweigerd: een allowlist, geen blocklist. Zo kan
 * er geen inhoud (ADR-0001) of een onbekend veld binnenkomen via een vorm die we niet voorzagen.
 */
import { ApiError } from './http'
import type { Route } from './routes'

export const MAX_BODY_BYTES = 2048
export const MAX_URL_BYTES = 2048
export const MAX_AUTHORIZATION_BYTES = 8192

export const SEAT_ID = /^s_[A-Za-z0-9_-]{22}$/
const CURSOR = /^[A-Za-z0-9_-]{1,64}$/
const INTEGER = /^[1-9][0-9]{0,3}$/

const bad = () => new ApiError(400, 'ongeldig-verzoek')
const utf8 = new TextEncoder()

/**
 * Groottes vóór elke andere verwerking (spec §2). Waarom eerst: een te grote invoer mag geen
 * werk kosten (parsen, RSA, database) en wordt nooit gelezen of gelogd.
 */
export function checkSizes(request: Request): void {
  if (utf8.encode(request.url).length > MAX_URL_BYTES) throw new ApiError(413, 'te-groot')
  const auth = request.headers.get('Authorization')
  if (auth !== null && utf8.encode(auth).length > MAX_AUTHORIZATION_BYTES) throw new ApiError(431, 'te-groot')
  const length = request.headers.get('Content-Length')
  if (length !== null) {
    // Een ongeldige Content-Length behandelen we als te groot: liever weigeren dan gissen.
    if (!/^[0-9]{1,10}$/.test(length) || Number(length) > MAX_BODY_BYTES) throw new ApiError(413, 'te-groot')
  }
}

/**
 * Leest de body, hoogstens MAX_BODY_BYTES. Meer: 413 en de rest wordt niet gelezen. Waarom
 * streamen: Content-Length kan ontbreken (chunked) of liegen.
 */
export async function readBody(request: Request): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      void reader.cancel().catch(() => {})
      throw new ApiError(413, 'te-groot')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    bytes.set(c, offset)
    offset += c.byteLength
  }
  return bytes
}

const decoder = new TextDecoder('utf-8', { fatal: true })

/**
 * Een body is leeg (eventueel alleen whitespace) of exact een leeg JSON-object (spec §2). Een
 * GET heeft nooit een body. De inhoud wordt nooit teruggegeven of gelogd.
 */
export function checkBody(method: string, contentType: string | null, bytes: Uint8Array): void {
  let text: string
  try {
    text = decoder.decode(bytes)
  } catch {
    throw bad()
  }
  if (text.trim() === '') return
  if (method !== 'POST') throw bad()
  // Alleen application/json, eventueel met parameters (charset). Andere types: 415.
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase()
  if (type !== 'application/json') throw new ApiError(415, 'verkeerd-type')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw bad()
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length !== 0) throw bad()
}

export type Query = Partial<Record<'limit' | 'cursor', string | number>>

/**
 * Queryparameters: alleen die van de route, elk hoogstens één keer, met een geldige waarde
 * (spec §2). Geparsed op de ruwe tekst, niet via URLSearchParams, zodat een dubbele parameter of
 * een lege sleutel (`?&`) niet stil verdwijnt.
 */
export function parseQuery(url: URL, route: Route): Query {
  const raw = url.search.startsWith('?') ? url.search.slice(1) : url.search
  const result: Query = {}
  if (raw === '') return result
  const seen = new Set<string>()
  for (const part of raw.split('&')) {
    const eq = part.indexOf('=')
    if (eq <= 0) throw bad()
    const name = part.slice(0, eq)
    const value = part.slice(eq + 1)
    // Alleen tekens die geen decodering nodig hebben: een cursor en een getal hebben er geen nodig.
    if (!/^[a-z]{1,16}$/.test(name) || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw bad()
    const param = route.query.find((q) => q.name === name)
    if (!param || seen.has(name)) throw bad()
    seen.add(name)
    if (param.kind === 'integer') {
      if (!INTEGER.test(value)) throw bad()
      const n = Number(value)
      if (n < param.min || n > param.max) throw bad()
      result[name as 'limit'] = n
    } else {
      if (!CURSOR.test(value)) throw bad()
      result[name as 'cursor'] = value
    }
  }
  return result
}

/** Het pad-ID van `release` (spec §4.5). */
export function checkSeatId(raw: string | undefined): string {
  if (raw === undefined || !SEAT_ID.test(raw)) throw bad()
  return raw
}
