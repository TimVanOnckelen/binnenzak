/*
 * Gezinsplan in het `.binnenzak`-formaat (ADR-0003, spec docs/specs/bestandsformaat.md §3 t.e.m. §7).
 *
 * Eén pad voor elk bestand en elke oude bron (spec §5):
 *   bron -> envelop -> migrate() -> foto controleren -> posities en weergave normaliseren
 *        -> schema v4 -> normalizePlanReport (sanitizer)
 * Ook een geldig bestand met de huidige versie gaat door de sanitizer: het schema is een
 * structuurcontrole, geen beveiliging (spec §8.1).
 *
 * Privacy (ADR-0001): fouten zijn een FormatError met alleen een code. Niets hier logt.
 */
import { t } from '../i18n'
import {
  FormatError,
  decodeFileBytes,
  decryptEnvelope,
  encryptEnvelope,
  fromTemplate,
  hasOwn,
  isDate,
  isObject,
  isUuid,
  newEnvelope,
  omitKeys,
  orderKeys,
  parseJsonText,
  randomId,
  assertNoPlaintextCollaboration,
  cleanComments,
  mergeCollaboration,
  readEnvelope,
  runMigrations,
  stripBom,
  withoutCollaboration,
  writeEnvelope,
  type Comment,
  type CryptoErrorCode,
  type Envelope,
  type HistoryEntry,
  type FormatErrorCode,
  type JsonObject,
  type MigrationContext,
  type MigrationStep,
} from '@binnenzak/core'
import { COLORS } from '../constants'
import { decodeGpl, normalizePlanReport } from '../model'
import { dslToPlan } from '../types/planDSL'
import { POSITION_MAX, POSITION_MIN, normalizePayloadPositions } from '../positions'
import { isViewKey } from '../views/registry'
import type { FamilyPlan } from '../types'

export const APP_ID = 'gezinsplan'
/**
 * Versie 3 sinds #130: `x`/`y` van een aspect kregen een betekenis (de positie van de kaart,
 * spec mindmap-bewerken.md §3.1). Waarom een nieuwe versie en niet additief binnen 2: de vroegere
 * app schreef al `x`/`y` in een ander assenstelsel, en die waarden zitten nog in v2-bestanden.
 * Een nieuwe betekenis voor een bestaand veld vraagt een migratie (ADR-0003 punt 4).
 */
/*
 * Versie 4 sinds #158 (B-56, spec weergaven.md §10): het optionele veld `view`, de gekozen
 * weergave. Waarom een nieuwe versie voor een optioneel veld: de waarde komt uit een vaste lijst
 * (`enum`). Een v3-app zou het veld als onbekend bewaren, maar een v4-plan met een weergave die de
 * v3-app niet kent, hoort alleen-lezen te openen in plaats van de keuze stil te negeren; en een
 * volgende weergave krijgt zo ook een nieuwe versie (ADR-0003 punt 4).
 */
export const CURRENT_SCHEMA_VERSION = 4

/* ---------- schema v2, v3 en v4, handgeschreven spiegels van payload.v2/v3/v4.schema.json ---------- */

const COLOR = /^#[0-9a-fA-F]{6}$/
/** Zelfde patroon als in het schema (hoofdlettergevoelig, zoals JSON Schema). */
export const PHOTO_PATTERN = /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+$/

const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const opt = (o: JsonObject, k: string, check: (v: unknown) => boolean) => !hasOwn(o, k) || check(o[k])
const req = (o: JsonObject, keys: string[]) => keys.every((k) => hasOwn(o, k))
const arrayOf = (check: (v: unknown) => boolean) => (v: unknown) => Array.isArray(v) && v.every(check)

const isSection = (v: unknown) => isObject(v) && req(v, ['id', 'title', 'content']) && isUuid(v.id) && isStr(v.title) && isStr(v.content)

const isDetail = (v: unknown) =>
  isObject(v) &&
  req(v, ['id', 'content']) &&
  isUuid(v.id) &&
  isStr(v.content) &&
  opt(v, 'startNewRow', (x) => typeof x === 'boolean') &&
  opt(v, 'sections', arrayOf(isSection))

/** Zoals `"type": "integer", "minimum": -5000, "maximum": 5000` in payload.v3.schema.json. */
const isPositionCoordinate = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= POSITION_MIN && v <= POSITION_MAX

/** Het aspect van versie 2 (`x`/`y` zonder betekenis) of 3 (`x`/`y` als positie, altijd samen). */
const isAspectOf = (version: 2 | 3) => {
  const isAspect = (v: unknown): boolean =>
    isObject(v) &&
    req(v, ['id', 'title', 'color', 'details']) &&
    isUuid(v.id) &&
    isStr(v.title) &&
    isStr(v.color) &&
    COLOR.test(v.color) &&
    (version === 2
      ? ['x', 'y'].every((k) => opt(v, k, isNum))
      : // `dependentRequired: { x: [y], y: [x] }`: allebei of geen van beide.
        hasOwn(v, 'x') === hasOwn(v, 'y') && ['x', 'y'].every((k) => opt(v, k, isPositionCoordinate))) &&
    ['width', 'height'].every((k) => opt(v, k, isNum)) &&
    arrayOf(isDetail)(v.details) &&
    opt(v, 'subAspects', arrayOf(isAspect))
  return isAspect
}
const isAspectV2 = isAspectOf(2)
const isAspectV3 = isAspectOf(3)

const isPerson = (v: unknown) =>
  isObject(v) && req(v, ['id', 'name']) && isUuid(v.id) && isStr(v.name) && opt(v, 'photo', (x) => isStr(x) && PHOTO_PATTERN.test(x))

/** Valideert een payload zoals payload.v2.schema.json. Uniciteit van id's herstelt de normalisatie. */
export const isValidPayloadV2 = (p: unknown): boolean =>
  isObject(p) && req(p, ['familyMember', 'aspects']) && isPerson(p.familyMember) && arrayOf(isAspectV2)(p.aspects)

/** Valideert een payload zoals payload.v3.schema.json. */
export const isValidPayloadV3 = (p: unknown): boolean =>
  isObject(p) && req(p, ['familyMember', 'aspects']) && isPerson(p.familyMember) && arrayOf(isAspectV3)(p.aspects)

/** Valideert een payload zoals payload.v4.schema.json (de huidige versie): v3 plus `view` uit de allowlist. */
export const isValidPayloadV4 = (p: unknown): boolean => isValidPayloadV3(p) && opt(p as JsonObject, 'view', isViewKey)

/* ---------- migratie 1 -> 2 (spec §4) ---------- */

/** Velden van het oude FamilyPlan die in versie 2 in de envelop staan, niet in de payload. */
const ENVELOPE_FIELDS = ['id', 'createdAt', 'updatedAt'] as const

/**
 * Migratie 1 -> 2. Puur: geen DOM, geen sanitizer (dat doet het leespad erna).
 *
 * Stap 1 van de spec (id en data naar de envelop) gebeurt hier alleen als "uit de payload
 * halen": een migratie krijgt alleen de payload. Een envelop met schemaVersion 1 heeft al een
 * geldige id en geldige data (anders valideert ze niet), en bij de import vult
 * legacyPlanToEnvelope ze vooraf vanuit het oude plan in (spec §5).
 *
 * Bekende velden met een verkeerd type worden hersteld of weggelaten; onbekende velden blijven.
 */
function migrate1to2(input: unknown, ctx: MigrationContext): unknown {
  if (!isObject(input)) throw new FormatError('ongeldig')
  const seen = new Set<string>()
  const uid = (id: unknown) => {
    const next = isUuid(id) && !seen.has(id) ? id : ctx.newId()
    seen.add(next)
    return next
  }
  const text = (v: unknown) => (isStr(v) ? v : '')
  const objects = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : [])
  // Velden met een verkeerd type weglaten; `undefined` valt weg bij het schrijven en de validatie.
  const keepIf = (o: JsonObject, k: string, check: (v: unknown) => boolean) => (hasOwn(o, k) && check(o[k]) ? o[k] : undefined)
  const withoutUndefined = (o: JsonObject) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

  const section = (s: JsonObject) => ({ ...s, id: uid(s.id), title: text(s.title), content: text(s.content) })
  const detail = (d: unknown): JsonObject | null => {
    if (isStr(d)) return { id: uid(undefined), content: d }
    if (!isObject(d)) return null
    return withoutUndefined({
      ...d,
      id: uid(d.id),
      content: text(d.content),
      startNewRow: keepIf(d, 'startNewRow', (x) => typeof x === 'boolean'),
      sections: hasOwn(d, 'sections') ? objects(d.sections).map(section) : undefined,
    })
  }
  const aspect = (a: JsonObject): JsonObject =>
    withoutUndefined({
      ...a,
      id: uid(a.id),
      title: text(a.title),
      color: isStr(a.color) && COLOR.test(a.color) ? a.color : COLORS[0],
      x: keepIf(a, 'x', isNum),
      y: keepIf(a, 'y', isNum),
      width: keepIf(a, 'width', isNum),
      height: keepIf(a, 'height', isNum),
      details: (Array.isArray(a.details) ? a.details : []).map(detail).filter((d): d is JsonObject => d !== null),
      subAspects: hasOwn(a, 'subAspects') ? objects(a.subAspects).map(aspect) : undefined,
    })

  const fm = isObject(input.familyMember) ? input.familyMember : null
  // De persoon eerst, dan de aspecten in volgorde: zo krijgt bij dubbele id's het eerste
  // onderdeel de bestaande id en zijn de nieuwe id's voorspelbaar in tests.
  const familyMember = fm
    ? withoutUndefined({ ...fm, id: uid(fm.id), name: text(fm.name), photo: keepIf(fm, 'photo', isStr) })
    : { id: uid(undefined), name: '' }
  return { ...omitKeys(input, ENVELOPE_FIELDS), familyMember, aspects: objects(input.aspects).map(aspect) }
}

/* ---------- migratie 2 -> 3 (spec mindmap-bewerken.md §3.2) ---------- */

/** Haalt `x` en `y` weg van een aspect en, recursief, van al zijn subaspecten. */
function withoutOldPosition(a: unknown): unknown {
  if (!isObject(a)) return a
  const rest = omitKeys(a, ['x', 'y'])
  return Array.isArray(a.subAspects) ? { ...rest, subAspects: a.subAspects.map(withoutOldPosition) } : rest
}

/**
 * Migratie 2 -> 3: wist `x` en `y` op elk niveau. Waarom wissen en niet omrekenen: in versie 2
 * hadden ze geen betekenis, en wat erin staat komt uit het viewBox-stelsel van de vroegere
 * SVG-mindmap (vóór commit 4206b7a). Omrekenen zou kaarten op een willekeurige plek zetten; zonder
 * positie staan ze op hun automatische plek, zoals de gebruiker ze tot nu zag.
 *
 * Puur (geen DOM, geen opslag), geen nieuwe id's. Al het andere blijft, ook de volgorde van de
 * velden, `width`, `height` en onbekende velden (ADR-0003 punt 5). Vreemde structuren blijven
 * staan: daarover oordeelt het schema erna.
 */
function migrate2to3(input: unknown): unknown {
  if (!isObject(input)) throw new FormatError('ongeldig')
  if (!Array.isArray(input.aspects)) return input
  return { ...input, aspects: input.aspects.map(withoutOldPosition) }
}

/* ---------- migratie 3 -> 4 (spec weergaven.md §10, B-56) ---------- */

/**
 * Migratie 3 -> 4 is de identiteit: versie 4 voegt alleen het optionele veld `view` toe, en geen
 * v3-schrijver zette dat veld. Ontbreekt het, dan geldt de mindmap. Waarom toch een stap: de
 * runner eist een stap per versie, zodat een vergeten stap nooit stil overgeslagen wordt.
 * Een niet-object weigeren we hier al, zoals de vorige stappen.
 */
function migrate3to4(input: unknown): unknown {
  if (!isObject(input)) throw new FormatError('ongeldig')
  return input
}

const STEPS: ReadonlyMap<number, MigrationStep> = new Map([
  [1, migrate1to2],
  [2, migrate2to3],
  [3, migrate3to4],
])

/**
 * `migrate(fromVersion, payload)` van Gezinsplan (ADR-0003 punt 4). Brengt een payload naar
 * CURRENT_SCHEMA_VERSION; op de huidige versie verandert er niets.
 */
export const migrate = (fromVersion: number, payload: unknown, newId: () => string = randomId): unknown =>
  runMigrations(STEPS, fromVersion, CURRENT_SCHEMA_VERSION, payload, { newId })

/* ---------- envelop <-> plan ---------- */

/**
 * Alles van een document dat niet in FamilyPlan past: kind, lock, history, comments, encryption
 * en onbekende velden van de envelop, plus onbekende payloadvelden die botsen met de namen
 * id/createdAt/updatedAt van FamilyPlan. Dat moet mee terug bij bewaren (ADR-0003 punt 5).
 */
export interface DocumentMeta {
  envelope: JsonObject
  payloadReserved: [string, unknown][]
}

/** Velden van de envelop die uit het plan komen en dus niet in DocumentMeta horen. */
const DERIVED = ['formatVersion', 'app', 'schemaVersion', 'id', 'createdAt', 'updatedAt', 'payload'] as const

export const newDocumentMeta = (): DocumentMeta => ({
  envelope: { kind: 'document', lock: null, history: [], comments: [], encryption: null },
  payloadReserved: [],
})

const PAYLOAD_KEYS = ['familyMember', 'aspects', 'view']
const PERSON_KEYS = ['id', 'name', 'photo']
const ASPECT_KEYS = ['id', 'title', 'color', 'x', 'y', 'width', 'height', 'details', 'subAspects']
const DETAIL_KEYS = ['id', 'content', 'startNewRow', 'sections']
const SECTION_KEYS = ['id', 'title', 'content']

const orderSection = (s: JsonObject) => orderKeys(s, SECTION_KEYS)
const orderDetail = (d: JsonObject) =>
  orderKeys({ ...d, sections: Array.isArray(d.sections) ? d.sections.map(orderSection) : d.sections }, DETAIL_KEYS)
const orderAspect = (a: JsonObject): JsonObject =>
  orderKeys(
    {
      ...a,
      details: Array.isArray(a.details) ? a.details.map(orderDetail) : a.details,
      subAspects: Array.isArray(a.subAspects) ? a.subAspects.map(orderAspect) : a.subAspects,
    },
    ASPECT_KEYS,
  )

const toIso = (d: Date) => (Number.isFinite(d.getTime()) ? d.toISOString() : new Date().toISOString())

/**
 * Plan naar envelop. Pure omzetting zonder sanitizer; serializePlan beslist daarover.
 * Volgorde van de velden volgens spec §2.2, onbekende velden erna.
 */
export function planToEnvelope(plan: FamilyPlan, meta: DocumentMeta): Envelope {
  const p = plan as unknown as JsonObject
  const rest = omitKeys(p, ENVELOPE_FIELDS)
  const payload = orderKeys(
    {
      ...rest,
      ...Object.fromEntries(meta.payloadReserved),
      familyMember: isObject(rest.familyMember) ? orderKeys(rest.familyMember, PERSON_KEYS) : rest.familyMember,
      aspects: Array.isArray(rest.aspects) ? (rest.aspects as JsonObject[]).map(orderAspect) : rest.aspects,
    },
    PAYLOAD_KEYS,
  )
  return {
    ...newEnvelope({
      app: APP_ID,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      id: plan.id,
      createdAt: toIso(plan.createdAt),
      updatedAt: toIso(plan.updatedAt),
      payload,
    }),
    ...omitKeys(meta.envelope, DERIVED),
    payload,
  } as Envelope
}

export interface SerializeOptions {
  /**
   * Sanitizer opnieuw toepassen. Standaard aan: een bestand verlaat de app, dus de schrijver
   * mag nooit een externe afbeelding of script wegschrijven, ook niet als een codepad de state
   * toch vervuilde (#4, #51, spec §6). De autosave zet het uit: die blijft in de browser, en
   * het leespad saniteert bij het laden opnieuw. Zo kost elke toetsaanslag geen DOMPurify-ronde
   * over een plan van enkele MB.
   */
  sanitize?: boolean
  /**
   * Opmerkingen en geschiedenis weglaten (#24): voor een kopie die naar iemand buiten het team
   * gaat. Het plan en onbekende velden blijven.
   */
  withoutCollaboration?: boolean
}

/** Plan naar `.binnenzak`-tekst. Gooit FormatError('ongeldig') als het resultaat niet geldig is. */
export function serializePlan(plan: FamilyPlan, meta: DocumentMeta, opts: SerializeOptions = {}): string {
  const clean = opts.sanitize === false ? plan : normalizePlanReport(plan).plan
  const full = planToEnvelope(clean, meta)
  const env = opts.withoutCollaboration ? withoutCollaboration(full) : full
  // Liever een melding dan een bestand dat we zelf niet meer openen.
  if (!isValidPayloadV4(env.payload)) throw new FormatError('ongeldig')
  // Nooit opmerkingen of namen leesbaar naast een versleutelde payload (spec §8 punt 7).
  assertNoPlaintextCollaboration(env)
  return writeEnvelope(env)
}

/* ---------- opmerkingen en geschiedenis (#24) ---------- */

const listOf = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

export const commentsOf = (meta: DocumentMeta): Comment[] => listOf<Comment>(meta.envelope.comments)
export const historyOf = (meta: DocumentMeta): HistoryEntry[] => listOf<HistoryEntry>(meta.envelope.history)

/** Zet opmerkingen en geschiedenis in een kopie van `meta`; de rest van de envelop blijft. */
export const withCollaboration = (meta: DocumentMeta, history: HistoryEntry[], comments: Comment[]): DocumentMeta => ({
  ...meta,
  envelope: { ...meta.envelope, history, comments },
})

/**
 * Voegt de opmerkingen en de geschiedenis van twee versies van hetzelfde bestand samen (laag 1
 * van architectuur §6.4). De rest van `ours` blijft; het scherm waarin de gebruiker de
 * inhoud kiest, hoort bij het samenvoegen zelf en komt niet uit dit issue.
 * In de app: usePlanStore.replace, als een bestand van hetzelfde document opent.
 */
export const mergeDocumentMeta = (ours: DocumentMeta, theirs: DocumentMeta): DocumentMeta => {
  const merged = mergeCollaboration(
    { history: historyOf(ours), comments: commentsOf(ours) },
    { history: historyOf(theirs), comments: commentsOf(theirs) },
  )
  return withCollaboration(ours, merged.history, merged.comments)
}

/**
 * Id van elk onderdeel waar een opmerking aan kan hangen, met de naam van het domein of de persoon
 * waar het bij hoort. Alleen voor het scherm: de namen komen nooit in een geschiedenisregel.
 * Een detail of onderdeel krijgt de naam van zijn domein.
 */
export function nodeLabels(plan: FamilyPlan): Map<string, string> {
  const labels = new Map<string, string>([[plan.familyMember.id, plan.familyMember.name]])
  const walk = (aspects: FamilyPlan['aspects']) => {
    for (const a of aspects) {
      labels.set(a.id, a.title)
      for (const d of a.details) {
        labels.set(d.id, a.title)
        for (const s of d.sections ?? []) labels.set(s.id, a.title)
      }
      if (a.subAspects) walk(a.subAspects)
    }
  }
  walk(plan.aspects)
  return labels
}

/* ---------- lezen ---------- */

export interface OpenedPlan {
  plan: FamilyPlan
  meta: DocumentMeta
  /** Hogere schemaVersion dan deze app kent: bekijken mag, wijzigen en bewaren niet (spec §4). */
  readOnly: boolean
  /** Afbeeldingen die de sanitizer of de fotocontrole verwijderde (#4). */
  removedImages: number
  fromTemplate: boolean
  /** De schemaVersion van de bron als er gemigreerd werd, anders null. */
  migratedFrom: number | null
  /**
   * Het bestand was versleuteld met een wachtwoordzin (#12). Dan stelt "Bewaren als bestand"
   * opnieuw de versleutelde export voor, en wordt het bestand niet gekoppeld (spec
   * versleuteling.md §4.1: geen stille klare kopie).
   */
  encrypted?: true
}

export interface ReadOptions {
  newId?: () => string
  now?: () => Date
}

/**
 * Een externe of andere ongeldige foto weglaten vóór de schemacontrole. Waarom niet weigeren:
 * dat deed de app ook bij .gpl niet (#4); de foto is het enige dat verloren gaat, en ze zou
 * toch nooit geladen worden. De gebruiker krijgt een melding (removedImages).
 */
function dropUnsafePhoto(payload: JsonObject): { payload: JsonObject; removed: number } {
  const fm = payload.familyMember
  if (!isObject(fm) || !hasOwn(fm, 'photo')) return { payload, removed: 0 }
  if (isStr(fm.photo) && PHOTO_PATTERN.test(fm.photo)) return { payload, removed: 0 }
  return { payload: { ...payload, familyMember: omitKeys(fm, ['photo']) }, removed: fm.photo ? 1 : 0 }
}

/**
 * Een `view` buiten de allowlist weglaten vóór de schemacontrole (spec weergaven.md §10). Waarom
 * niet weigeren: zoals bij een rare positie kost het alleen die waarde, niet het bestand; het plan
 * toont dan de mindmap. Waarom zonder log of melding: de waarde komt uit het bestand en is dus
 * onbetrouwbaar, en een melding zou niets helpen (ADR-0001). Zonder `view` of met een geldige
 * waarde blijft het dezelfde referentie.
 */
export function normalizePayloadView(payload: JsonObject): JsonObject {
  return hasOwn(payload, 'view') && !isViewKey(payload.view) ? omitKeys(payload, ['view']) : payload
}

/** Gevalideerde envelop (payload v4 of hoger) naar plan, via de sanitizer. */
function envelopeToPlan(env: Envelope, payload: JsonObject, removedBefore: number): Pick<OpenedPlan, 'plan' | 'meta' | 'removedImages'> {
  const payloadReserved = Object.entries(payload).filter(([k]) => (ENVELOPE_FIELDS as readonly string[]).includes(k))
  const raw = { ...omitKeys(payload, ENVELOPE_FIELDS), id: env.id, createdAt: env.createdAt, updatedAt: env.updatedAt }
  const report = normalizePlanReport(raw as unknown as FamilyPlan)
  return {
    plan: report.plan,
    meta: { envelope: { ...omitKeys(env, DERIVED), comments: cleanComments(listOf<Comment>(env.comments)) }, payloadReserved },
    removedImages: report.removedImages + removedBefore,
  }
}

/** Gemeenschappelijk leespad voor een JSON-waarde die een envelop zou moeten zijn. */
export function openEnvelopeValue(value: unknown, opts: ReadOptions = {}): OpenedPlan {
  const newId = opts.newId ?? randomId
  const now = (opts.now ?? (() => new Date()))().toISOString()
  let env = readEnvelope(value, APP_ID)
  const isTemplate = env.kind === 'template'
  if (isTemplate) env = fromTemplate(env, now, newId)

  if (env.schemaVersion > CURRENT_SCHEMA_VERSION) {
    // Alleen-lezen (spec §4): niet migreren en nooit terugschrijven. Het plan dient alleen om te
    // tonen en te exporteren; we normaliseren een kopie, zodat de payload zelf onaangeroerd blijft.
    const copy = structuredClone(env.payload) as JsonObject
    const { payload, removed } = dropUnsafePhoto(copy)
    // Ook hier normaliseren (op de kopie): een positie belandt als `left`/`top` in het scherm.
    // En de weergave: een onbekende waarde (bv. een weergave van een latere versie) toont de mindmap.
    const shown = normalizePayloadView(normalizePayloadPositions(payload))
    return { ...envelopeToPlan(env, shown, removed), readOnly: true, fromTemplate: isTemplate, migratedFrom: null }
  }

  const from = env.schemaVersion
  const migrated = migrate(from, env.payload, newId)
  if (!isObject(migrated)) throw new FormatError('ongeldig')
  const { payload: withSafePhoto, removed } = dropUnsafePhoto(migrated)
  // Vóór het schema, zoals de foto: een rare positie kost alleen die positie, niet het bestand
  // (spec mindmap-bewerken.md §2.3). Een plan zonder posities blijft dezelfde referentie.
  // Ook de weergave (spec weergaven.md §10): een onbekende waarde kost alleen die waarde.
  const payload = normalizePayloadView(normalizePayloadPositions(withSafePhoto))
  if (!isValidPayloadV4(payload)) throw new FormatError('ongeldig')
  const migratedEnv = { ...env, schemaVersion: CURRENT_SCHEMA_VERSION, payload }
  return {
    ...envelopeToPlan(migratedEnv, payload, removed),
    readOnly: false,
    fromTemplate: isTemplate,
    migratedFrom: from === CURRENT_SCHEMA_VERSION ? null : from,
  }
}

/* ---------- import van oude Gezinsplan-gegevens (spec §5) ---------- */

const legacyDate = (v: unknown, fallback: string): string => {
  if (isDate(v) && Number.isFinite(Date.parse(v))) return v
  if (v instanceof Date && Number.isFinite(v.getTime())) return v.toISOString()
  return fallback
}

/**
 * Oud FamilyPlan (localStorage, .gpl, DSL) naar een envelop met schemaVersion 1. De id en de
 * data komen uit het oude plan als ze geldig zijn, anders nieuw (spec §5).
 */
export function legacyPlanToEnvelope(raw: unknown, opts: ReadOptions = {}): Envelope {
  if (!isObject(raw)) throw new FormatError('ongeldig')
  const newId = opts.newId ?? randomId
  const now = (opts.now ?? (() => new Date()))().toISOString()
  return newEnvelope({
    app: APP_ID,
    schemaVersion: 1,
    id: isUuid(raw.id) ? raw.id : newId(),
    createdAt: legacyDate(raw.createdAt, now),
    updatedAt: legacyDate(raw.updatedAt, now),
    // Date-objecten (uit dslToPlan) worden strings, zoals ze in localStorage stonden.
    payload: JSON.parse(JSON.stringify(raw)),
  })
}

export const openLegacyPlan = (raw: unknown, opts: ReadOptions = {}): OpenedPlan =>
  openEnvelopeValue(legacyPlanToEnvelope(raw, opts), opts)

/** Een .gpl-bestand (base64 van JSON) importeren. Elke leesfout wordt `geen-json`. */
export function importGpl(text: string, opts: ReadOptions = {}): OpenedPlan {
  let raw: unknown
  try {
    raw = decodeGpl(stripBom(text))
  } catch {
    throw new FormatError('geen-json')
  }
  if (!isObject(raw)) throw new FormatError('geen-json')
  return openLegacyPlan(raw, opts)
}

/** DSL-tekst importeren. Alleen een functie, zonder knop in de UI (B-17). */
export const importDsl = (text: string, opts: ReadOptions = {}): OpenedPlan => openLegacyPlan(dslToPlan(text).plan, opts)

/**
 * Bestandstekst openen: `.binnenzak` als de inhoud (na witruimte) met `{` begint, anders het
 * oude `.gpl` (spec §5). De extensie beslist niet: het veld `app` en de inhoud wel.
 */
export function openText(text: string, opts: ReadOptions = {}): OpenedPlan {
  const t = stripBom(text)
  if (t.trimStart().startsWith('{')) return openEnvelopeValue(parseJsonText(t), opts)
  return importGpl(t, opts)
}

/* ---------- versleutelde bestanden (#12, spec versleuteling.md §4 en §5) ---------- */

/**
 * true als openText faalde omdat het bestand versleuteld is: dan vraagt de app de zin en
 * roept ze openEncryptedText aan. Waarom via de fout: readEnvelope blijft synchroon (§5.5).
 */
export const needsPassphrase = (error: unknown): boolean => error instanceof FormatError && error.code === 'versleuteld'

/**
 * Een versleuteld `.binnenzak`-bestand openen met de zin. Na het ontsleutelen hetzelfde pad als
 * elk ander bestand (migratie, schema, sanitizer): het binnenste object is onbetrouwbaar.
 * De zin en de afgeleide sleutel blijven nergens bewaard.
 */
export async function openEncryptedText(text: string, zin: string, opts: ReadOptions = {}): Promise<OpenedPlan> {
  const env = await decryptEnvelope(parseJsonText(stripBom(text)), zin, APP_ID)
  return { ...openEnvelopeValue(env, opts), encrypted: true }
}

/**
 * Een `.binnenzak`-tekst (uit serializePlan, dus al gesaniteerd en met begrensde history)
 * versleutelen met een zin. Geeft de tekst van het versleutelde bestand.
 */
export async function encryptPlanText(text: string, zin: string): Promise<string> {
  const env = readEnvelope(parseJsonText(text), APP_ID)
  return writeEnvelope(await encryptEnvelope(env, zin))
}

/** Bestandsbytes openen (grootte en UTF-8 eerst, spec §6 en §7). */
export const openBytes = (bytes: Uint8Array, opts: ReadOptions = {}): OpenedPlan => openText(decodeFileBytes(bytes), opts)

/* ---------- meldingen (spec §7) ---------- */

const textNotOpened = () => t('melding.fileNotOpened')

/**
 * Vaste tekst per foutcode. Bewust nooit iets uit het bestand of uit de fout zelf: een
 * melding kan op een gedeeld scherm staan (ADR-0001, B-16).
 */
export const formatErrorText = (code: FormatErrorCode): string => {
  switch (code) {
    case 'te-groot':
      return t('formaat.teGroot')
    case 'nieuwere-envelop':
      return t('formaat.nieuwereEnvelop')
    case 'andere-app':
      return t('formaat.andereApp')
    case 'versleuteld':
      return t('formaat.versleuteld')
    case 'ongeldig':
      return t('formaat.ongeldig')
    case 'nieuwere-payload':
      return t('formaat.nieuwerePayload')
    default:
      return textNotOpened()
  }
}

/**
 * Vaste tekst per foutcode van de versleuteling (versleuteling.md §6). Zelfde regel: nooit iets
 * uit het bestand, de zin of de fout van de browser.
 */
const CRYPTO_ERROR_TEXT: Record<CryptoErrorCode, () => string> = {
  'verkeerde-zin': () => t('versleuteling.fout.verkeerdeZin'),
  'onbekende-versleuteling': () => t('versleuteling.fout.onbekendeVersleuteling'),
  'ongeldige-versleuteling': () => t('versleuteling.fout.ongeldigeVersleuteling'),
  'zin-te-kort': () => t('versleuteling.fout.zinTeKort'),
  'zin-te-lang': () => t('versleuteling.fout.zinTeLang'),
  'zinnen-verschillen': () => t('versleuteling.fout.zinnenVerschillen'),
  'prf-niet-beschikbaar': () => t('versleuteling.fout.prfNietBeschikbaar'),
  'passkey-geannuleerd': () => t('versleuteling.fout.passkeyGeannuleerd'),
  'passkey-past-niet': () => t('versleuteling.fout.passkeyPastNiet'),
  'sleutel-kwijt': () => t('versleuteling.fout.sleutelKwijt'),
  'geen-webcrypto': () => t('versleuteling.fout.geenWebcrypto'),
  'herversleutelen-mislukt': () => t('versleuteling.fout.herversleutelenMislukt'),
  // Intern signaal (het ontgrendelscherm); deze tekst verschijnt alleen in een pad zonder dat scherm.
  vergrendeld: () => t('versleuteling.fout.vergrendeld'),
}

/** Vaste tekst per foutcode van de versleuteling, opgelost bij het renderen (taalwissel, #83). */
export const cryptoErrorText = (code: CryptoErrorCode): string => CRYPTO_ERROR_TEXT[code]()

/** Foutcode van een onbekende fout; alles wat geen FormatError is, telt als `ongeldig`. */
export const errorCode = (e: unknown): FormatErrorCode => (e instanceof FormatError ? e.code : 'ongeldig')
