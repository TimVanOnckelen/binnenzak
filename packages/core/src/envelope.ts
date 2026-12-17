/*
 * De `.binnenzak`-envelop (ADR-0003, spec docs/specs/bestandsformaat.md).
 *
 * Alles hier is puur: geen DOM, geen opslag, geen netwerk. Een lezer haalt nooit iets op
 * (ADR-0001). Elke invoer is onbetrouwbaar (spec §8): we valideren tegen een handgeschreven
 * spiegel van packages/core/schema/envelope.v1.schema.json. Waarom niet Ajv in de app: Ajv
 * compileert schema's met `new Function`, en de CSP laat geen `unsafe-eval` toe (spec §8.2).
 * envelope.test.ts bewijst dat deze validatie en het schema het over elke fixture eens zijn.
 *
 * Privacy (ADR-0001, B-16): een FormatError draagt alleen een vaste code, nooit inhoud,
 * veldwaarden of paden. Zo kan een fout veilig gelogd of in een diagnoserapport gezet worden.
 */

export const FORMAT_VERSION = 1
export const FILE_EXTENSION = '.binnenzak'
/** Eén MIME-type voor alle apps (B-20). */
export const MIME_TYPE = 'application/vnd.binnenzak+json'
/** ADR-0003 punt 7. */
export const HISTORY_LIMIT = 200
export const SUMMARY_MAX_LENGTH = 500
/**
 * Leesgrens (spec §6). Zo'n bestand komt niet uit onze schrijver (harde limiet 10 MB) en kan de
 * tab laten vastlopen bij JSON.parse. De waarde wacht op bevestiging door een mens.
 */
export const READ_MAX_BYTES = 30_000_000

export type FormatErrorCode =
  | 'te-groot'
  | 'geen-json'
  | 'geen-envelop'
  | 'nieuwere-envelop'
  | 'andere-app'
  | 'versleuteld'
  | 'ongeldig'
  | 'nieuwere-payload'

/** Fout bij lezen of schrijven. Bevat bewust alleen de code (geen inhoud, ADR-0001). */
export class FormatError extends Error {
  readonly code: FormatErrorCode
  constructor(code: FormatErrorCode) {
    super(`binnenzak-formaat: ${code}`)
    this.name = 'FormatError'
    this.code = code
  }
}

export const isFormatError = (e: unknown): e is FormatError => e instanceof FormatError

export type Kind = 'document' | 'template'

export interface Lock {
  by: string | null
  at: string
  expiresAt: string
}

export interface HistoryEntry {
  by: string | null
  at: string
  summary: string
}

export interface Comment {
  id: string
  nodeId: string
  by: string | null
  at: string
  text: string
  resolved: boolean
  /** Tijdstip van de laatste statuswijziging (opgelost of heropend). Optioneel: oudere bestanden hebben het niet. */
  statusAt?: string
  /**
   * Grafsteen (#93): de opmerking werd verwijderd. Dan zijn `text` leeg en `by` null; alleen id,
   * nodeId en het tijdstip van verwijderen blijven, zodat samenvoegen de verwijdering kan laten winnen.
   */
  deleted?: true
}

export interface Encryption {
  alg: string
  kdf: string | null
  params: Record<string, unknown>
  iv: string
  keyRef: string | null
}

/**
 * Een envelop zoals ze in het geheugen leeft. Onbekende velden blijven als eigen sleutels op
 * het object staan (ADR-0003 punt 5) en worden ongewijzigd teruggeschreven.
 */
export interface Envelope {
  formatVersion: number
  app: string
  schemaVersion: number
  kind: Kind
  id: string
  createdAt: string
  updatedAt: string
  lock: Lock | null
  history: HistoryEntry[]
  comments: Comment[]
  encryption: Encryption | null
  payload: unknown
  [unknownField: string]: unknown
}

/** Volgorde van de bekende velden bij schrijven (spec §2.2). */
export const ENVELOPE_KEYS = [
  'formatVersion', 'app', 'schemaVersion', 'kind', 'id', 'createdAt', 'updatedAt',
  'lock', 'history', 'comments', 'encryption', 'payload',
] as const

const REQUIRED_KEYS = ['formatVersion', 'app', 'schemaVersion', 'kind', 'id', 'createdAt', 'updatedAt', 'payload'] as const

// Dezelfde patronen als in het schema. Ajv test `pattern` met de vlag `u`; voor deze ASCII-
// patronen maakt dat geen verschil.
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const APP_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
/**
 * Base64-tekens zonder witruimte, zoals het schema. Bewust lineair: een patroon met geneste
 * herhaling loopt op een payload van ±10 MB vast. De strenge controle (padding, lengte,
 * canoniek) doet crypto/base64.ts bij het ontsleutelen.
 */
export const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/

/* ---------- kleine, gedeelde controles ---------- */

export type JsonObject = Record<string, unknown>

/** "object" in de zin van JSON Schema: geen null en geen array. */
export const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Eigen sleutel. Waarom niet `in` of `obj.x !== undefined`: JSON.parse maakt van `__proto__` een
 * gewone eigen sleutel, en een geërfde waarde mag nooit als veld van het bestand tellen (spec §8.4).
 */
export const hasOwn = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key)

export const isString = (v: unknown): v is string => typeof v === 'string'
export const isUuid = (v: unknown): v is string => isString(v) && UUID_PATTERN.test(v)
export const isDate = (v: unknown): v is string => isString(v) && DATE_PATTERN.test(v)
const isNullableString = (v: unknown) => v === null || isString(v)
const isInteger = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

/**
 * Lengte zoals JSON Schema ze telt (`maxLength`): in Unicode-codepunten, niet in UTF-16-eenheden.
 * Geëxporteerd voor de payloadvalidatie van de apps (#175), zodat elke spiegel van een schema op
 * dezelfde manier telt als Ajv.
 */
export const codePoints = (s: string) => Array.from(s).length

/** Controleert alleen velden die er zijn, zoals `properties` in JSON Schema. */
const optional = (o: JsonObject, key: string, check: (v: unknown) => boolean) => !hasOwn(o, key) || check(o[key])
const required = (o: JsonObject, keys: readonly string[]) => keys.every((k) => hasOwn(o, k))

const isLock = (v: unknown) =>
  isObject(v) && required(v, ['by', 'at', 'expiresAt']) && isNullableString(v.by) && isDate(v.at) && isDate(v.expiresAt)

const isHistoryEntry = (v: unknown) =>
  isObject(v) &&
  required(v, ['by', 'at', 'summary']) &&
  isNullableString(v.by) &&
  isDate(v.at) &&
  isString(v.summary) &&
  codePoints(v.summary) <= SUMMARY_MAX_LENGTH

const isComment = (v: unknown) =>
  isObject(v) &&
  required(v, ['id', 'nodeId', 'by', 'at', 'text', 'resolved']) &&
  isUuid(v.id) &&
  isUuid(v.nodeId) &&
  isNullableString(v.by) &&
  isDate(v.at) &&
  isString(v.text) &&
  typeof v.resolved === 'boolean' &&
  optional(v, 'statusAt', isDate) &&
  optional(v, 'deleted', (x) => x === true)

const isEncryption = (v: unknown) =>
  isObject(v) &&
  required(v, ['alg', 'kdf', 'params', 'iv', 'keyRef']) &&
  isString(v.alg) &&
  isNullableString(v.kdf) &&
  isObject(v.params) &&
  optional(v.params, 'iterations', (x) => isInteger(x) && x >= 1) &&
  optional(v.params, 'salt', (x) => isString(x) && BASE64_PATTERN.test(x)) &&
  isString(v.iv) &&
  BASE64_PATTERN.test(v.iv) &&
  isNullableString(v.keyRef)

function checkEnvelope(v: unknown, historyLimit: number): v is Envelope {
  if (!isObject(v) || !required(v, REQUIRED_KEYS)) return false
  if (v.formatVersion !== FORMAT_VERSION) return false
  if (!isString(v.app) || !APP_PATTERN.test(v.app)) return false
  if (!isInteger(v.schemaVersion) || v.schemaVersion < 1) return false
  if (v.kind !== 'document' && v.kind !== 'template') return false
  if (!isUuid(v.id) || !isDate(v.createdAt) || !isDate(v.updatedAt)) return false
  if (!optional(v, 'lock', (x) => x === null || isLock(x))) return false
  if (!optional(v, 'history', (x) => Array.isArray(x) && x.length <= historyLimit && x.every(isHistoryEntry))) return false
  if (!optional(v, 'comments', (x) => Array.isArray(x) && x.every(isComment))) return false
  if (!optional(v, 'encryption', (x) => x === null || isEncryption(x))) return false
  // if/then/else van het schema: versleuteld = base64-string, anders een object.
  const encrypted = hasOwn(v, 'encryption') && isObject(v.encryption)
  if (!encrypted) return isObject(v.payload)
  // ADR-0012 (B-24): bij een versleuteld bestand staan history, comments en lock in de
  // ciphertext. Wat hier leesbaar staat, moet leeg zijn: anders lekt een schrijver ze toch.
  return (
    isString(v.payload) &&
    BASE64_PATTERN.test(v.payload) &&
    optional(v, 'history', (x) => Array.isArray(x) && x.length === 0) &&
    optional(v, 'comments', (x) => Array.isArray(x) && x.length === 0) &&
    optional(v, 'lock', (x) => x === null)
  )
}

/** Valideert een envelop zoals envelope.v1.schema.json (ook de grens van 200 history-regels). */
export const isValidEnvelope = (v: unknown): v is Envelope => checkEnvelope(v, HISTORY_LIMIT)

/* ---------- objecten opbouwen zonder prototype-risico ---------- */

/**
 * Nieuw object met eerst de bekende sleutels in vaste volgorde, daarna de onbekende in de
 * volgorde waarin ze stonden (spec §2.2). `undefined` valt weg, zoals in JSON.
 *
 * Waarom Object.fromEntries: die definieert eigen sleutels (CreateDataProperty). Een
 * toekenning `out[key] = v` met key `__proto__` zou het prototype van `out` vervangen.
 * Kanttekening: JavaScript zet sleutels die op een array-index lijken ("0", "12") altijd
 * vooraan. Een onbekend veld met zo'n naam blijft behouden, maar verschuift.
 */
export function orderKeys(o: JsonObject, known: readonly string[]): JsonObject {
  const entries: [string, unknown][] = []
  for (const k of known) if (hasOwn(o, k) && o[k] !== undefined) entries.push([k, o[k]])
  for (const k of Object.keys(o)) if (!known.includes(k) && o[k] !== undefined) entries.push([k, o[k]])
  return Object.fromEntries(entries)
}

/** Kopie zonder de opgegeven sleutels; behoudt alle andere eigen sleutels, ook `__proto__`. */
export const omitKeys = (o: JsonObject, keys: readonly string[]): JsonObject =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)))

/** Vult ontbrekende optionele velden aan met hun standaardwaarde (spec §2.1). */
function withDefaults(v: JsonObject): JsonObject {
  return {
    ...v,
    lock: hasOwn(v, 'lock') ? v.lock : null,
    history: hasOwn(v, 'history') ? v.history : [],
    comments: hasOwn(v, 'comments') ? v.comments : [],
    encryption: hasOwn(v, 'encryption') ? v.encryption : null,
  }
}

/* ---------- lezen ---------- */

/** Aantal UTF-8-bytes, zonder een gecodeerde kopie te maken (bestanden tot tientallen MB). */
export function utf8Length(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

/**
 * Bytes van een bestand naar tekst. `fatal`: ongeldige UTF-8 is een kapot of ander bestand, en
 * stil vervangen door U+FFFD zou inhoud beschadigen. TextDecoder slaat een BOM vanzelf over.
 */
export function decodeFileBytes(bytes: Uint8Array): string {
  if (bytes.byteLength > READ_MAX_BYTES) throw new FormatError('te-groot')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new FormatError('geen-json')
  }
}

/** Verwijdert een BOM vooraan (spec §1: een lezer moet die negeren). */
export const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)

/** Tekst naar JSON-waarde. Een SyntaxError citeert de invoer, dus die gooien we nooit door. */
export function parseJsonText(text: string): unknown {
  if (utf8Length(text) > READ_MAX_BYTES) throw new FormatError('te-groot')
  try {
    return JSON.parse(stripBom(text))
  } catch {
    throw new FormatError('geen-json')
  }
}

/**
 * Leest een envelop voor `app`. Gooit een FormatError met de code uit spec §7.
 * - Een hogere `schemaVersion` is hier geen fout: dat beslist de app (alleen-lezen, spec §4).
 * - Meer dan 200 history-regels is ook geen fout: weigeren zou gegevensverlies zijn; de
 *   schrijver begrenst bij het volgende bewaren (spec §2.3).
 */
export function readEnvelope(value: unknown, app: string): Envelope {
  const env = readAnyEnvelope(value, app)
  // Synchroon kan er niet ontsleuteld worden. Sinds #12 betekent deze code intern: "eerst
  // decryptEnvelope" (spec versleuteling.md §5.5). Het openpad vangt ze op en vraagt de zin.
  if (env.encryption !== null) throw new FormatError('versleuteld')
  return env
}

/**
 * Zoals readEnvelope, maar geeft een versleutelde envelop terug in plaats van `versleuteld` te
 * gooien. Alleen voor de versleuteling (crypto/fileCrypto.ts): de vorm van `encryption` zelf
 * controleert die daarna strenger.
 */
export function readEncryptedEnvelope(value: unknown, app: string): Envelope {
  const env = readAnyEnvelope(value, app)
  if (env.encryption === null) throw new FormatError('ongeldig')
  return env
}

function readAnyEnvelope(value: unknown, app: string): Envelope {
  if (!isObject(value) || !hasOwn(value, 'formatVersion')) throw new FormatError('geen-envelop')
  const fv = value.formatVersion
  if (!isInteger(fv) || fv < 1) throw new FormatError('geen-envelop')
  // Een onbekende envelop kunnen we niet veilig interpreteren, ook niet alleen-lezen (spec §4).
  if (fv > FORMAT_VERSION) throw new FormatError('nieuwere-envelop')
  const env = withDefaults(value)
  if (!checkEnvelope(env, Number.POSITIVE_INFINITY)) throw new FormatError('ongeldig')
  if (env.app !== app) throw new FormatError('andere-app')
  return env
}

/* ---------- schrijven ---------- */

const SUMMARY_OF_MERGED = /^(\d{1,9}) oudere wijzigingen samengevat$/

/**
 * Begrenst `history` tot `limit` regels (ADR-0003 punt 7, spec §2.3): de oudste regels worden
 * één samenvattingsregel. We gaan ervan uit dat de array chronologisch is (oudste eerst), zoals
 * een schrijver ze aanvult. De samenvatting bevat alleen een aantal, nooit inhoud of namen.
 */
export function capHistory(history: readonly HistoryEntry[], limit = HISTORY_LIMIT): HistoryEntry[] {
  if (history.length <= limit) return [...history]
  const cut = history.length - limit + 1
  const merged = history.slice(0, cut)
  // Een eerdere samenvatting telt voor het aantal dat ze al samenvatte.
  const count = merged.reduce((n, e) => {
    const m = e.by === null ? SUMMARY_OF_MERGED.exec(e.summary) : null
    return n + (m ? Number(m[1]) : 1)
  }, 0)
  return [{ by: null, at: merged[0].at, summary: `${count} oudere wijzigingen samengevat` }, ...history.slice(cut)]
}

/**
 * Schrijft een envelop als tekst: alle velden (ook de optionele), bekende velden in vaste
 * volgorde, history begrensd, 2 spaties inspringing, één `\n` op het einde en geen BOM (spec §1).
 * Weigert een envelop die niet geldig is: liever een melding dan een bestand dat niemand
 * nog kan openen.
 */
export function writeEnvelope(env: Envelope): string {
  const full = withDefaults(env)
  const history = Array.isArray(full.history) ? capHistory(full.history as HistoryEntry[]) : full.history
  const ordered = orderKeys({ ...full, history }, ENVELOPE_KEYS)
  if (!isValidEnvelope(ordered)) throw new FormatError('ongeldig')
  return `${JSON.stringify(ordered, null, 2)}\n`
}

/* ---------- maken ---------- */

export interface NewEnvelopeInput {
  app: string
  schemaVersion: number
  id: string
  createdAt: string
  updatedAt: string
  payload: unknown
  kind?: Kind
}

export const newEnvelope = (input: NewEnvelopeInput): Envelope => ({
  formatVersion: FORMAT_VERSION,
  app: input.app,
  schemaVersion: input.schemaVersion,
  kind: input.kind ?? 'document',
  id: input.id,
  createdAt: input.createdAt,
  updatedAt: input.updatedAt,
  lock: null,
  history: [],
  comments: [],
  encryption: null,
  payload: input.payload,
})

/**
 * Maakt van een sjabloon een nieuw document (B-18, spec §2.4). De payload en onbekende velden
 * blijven; alles wat bij het sjabloon zelf hoort (id, data, slot, geschiedenis, opmerkingen)
 * niet, zodat een nieuw plan geen sporen draagt van wie het sjabloon maakte.
 */
export function fromTemplate(env: Envelope, now: string, newId: () => string): Envelope {
  return { ...env, id: newId(), kind: 'document', createdAt: now, updatedAt: now, lock: null, history: [], comments: [] }
}
