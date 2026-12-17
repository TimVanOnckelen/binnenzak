/*
 * Signaleringsplan in het `.binnenzak`-formaat (ADR-0003, spec signaleringsplan.md §3, §9, §10).
 *
 * Eén leespad voor elk bestand (ook na het ontsleutelen):
 *   bron -> envelop (core) -> sjabloon? (S2) -> nieuwere versie? (alleen-lezen)
 *        -> migrate() -> onbekende view weg -> schema v1 -> unieke id's -> sanitizer -> schema v1
 * Ook een geldig bestand gaat door de sanitizer: het schema is een structuurcontrole, geen
 * beveiliging (§10 punt 2). De tweede schemacontrole na de sanitizer bewaakt dat een plan dat
 * opent, ook altijd bewaard kan worden (zie sanitizedPayload).
 *
 * Privacy (ADR-0001, B-16): elke fout is een FormatError of CryptoError met alleen een code, nooit
 * inhoud, veldwaarden, paden of aantallen. Niets in deze module logt. Geen netwerk.
 * Prototype-vervuiling (§10 punt 5): objecten met sleutels uit het bestand worden alleen gebouwd
 * met spreads en Object.fromEntries (CreateDataProperty), nooit met `obj[key] =` of Object.assign.
 */
import {
  ENVELOPE_KEYS,
  FORMAT_VERSION,
  FormatError,
  assertNoPlaintextCollaboration,
  cleanComments,
  decodeFileBytes,
  decryptEnvelope,
  encryptEnvelope,
  hasOwn,
  isObject,
  newEnvelope,
  omitKeys,
  orderKeys,
  parseJsonText,
  randomId,
  readEnvelope,
  runMigrations,
  withoutCollaboration,
  writeEnvelope,
  type Comment,
  type Envelope,
  type FormatErrorCode,
  type JsonObject,
  type MigrationStep,
} from '@binnenzak/core'
import { sanitizeHtml } from '@binnenzak/richtext'
import { hasUniqueIds, isValidPayloadV1, isView } from './validate'
import { LIJSTEN, type Contact, type Fase, type Item, type SignaleringsplanPayload } from './types'

export const APP_ID = 'signaleringsplan'
/** Versie 1 is de enige (spec §3.7). Een nieuwere versie opent alleen-lezen (ADR-0003 punt 4). */
export const CURRENT_SCHEMA_VERSION = 1

/* ---------- migratie (spec §3.7) ---------- */

/**
 * Lege stappentabel: er is nog geen versie om van te migreren. Waarom toch via runMigrations: zo
 * gelden dezelfde vangnetten als in Gezinsplan (`nieuwere-payload` voor een hogere versie,
 * `ongeldig` voor een versie onder 1) en krijgt versie 2 later gewoon een stap.
 */
const STEPS: ReadonlyMap<number, MigrationStep> = new Map()

/** `migrate(fromVersion, payload)` van Signaleringsplan. Op versie 1: dezelfde payload, ongewijzigd. */
export const migrate = (fromVersion: number, payload: unknown, newId: () => string = randomId): unknown =>
  runMigrations(STEPS, fromVersion, CURRENT_SCHEMA_VERSION, payload, { newId })

/* ---------- normaliseren en saneren ---------- */

/**
 * Een `view` buiten `bord`/`leesversie` weglaten vóór de schemacontrole (spec §3.3, §9). Waarom
 * niet weigeren: het kost alleen die keuze, niet het plan; het bord is de standaard. Waarom zonder
 * log of melding: de waarde komt uit het bestand en is onbetrouwbaar (ADR-0001). Zonder `view` of
 * met een geldige waarde blijft het dezelfde referentie.
 */
export function normalizePayloadView(payload: JsonObject): JsonObject {
  return hasOwn(payload, 'view') && !isView(payload.view) ? omitKeys(payload, ['view']) : payload
}

const sanitizeItem = (item: unknown): unknown =>
  isObject(item) && typeof item.html === 'string' ? { ...item, html: sanitizeHtml(item.html, 'beperkt') } : item

/**
 * Elk `item.html` door de sanitizer met het profiel `beperkt` (§3.3.1): zes tags, geen enkel
 * attribuut, dus nooit een URL die de browser ophaalt (ADR-0001). Bouwt nieuwe objecten en laat
 * onbekende velden staan (ADR-0003 punt 5). Een item dat al in de subset zit, blijft dezelfde
 * string (round-trip byte-gelijk, §3.3.1 punt 3). Defensief tegen een vorm die niet klopt: de
 * schrijver roept dit op aan state die een codepad kan vervuild hebben.
 */
export function sanitizeItems<T extends SignaleringsplanPayload>(payload: T): T {
  if (!Array.isArray(payload.fasen)) return payload
  const fasen = payload.fasen.map((fase: unknown) => {
    if (!isObject(fase)) return fase
    // De sleutels komen uit LIJSTEN (een vaste lijst in de code), nooit uit het bestand.
    const lijsten = LIJSTEN.filter((l) => Array.isArray(fase[l])).map((l) => [l, (fase[l] as unknown[]).map(sanitizeItem)] as const)
    return { ...fase, ...Object.fromEntries(lijsten) }
  })
  return { ...payload, fasen }
}

/**
 * Geldige payload naar het plan in het geheugen: saneren en daarna opnieuw tegen het schema.
 * Waarom die tweede controle: de sanitizer kan een string laten groeien (losse tekst krijgt een
 * `<p>`) of een tekenreferentie als `&#10;` omzetten in een echt besturingsteken. Zo'n plan zou
 * openen maar nooit meer bewaard kunnen worden (de schrijver weigert het). Liever meteen
 * `ongeldig` dan een plan waarin de begeleider werk verliest bij het bewaren. Restrisico: een
 * bestand dat Ajv geldig vindt, weigert de lezer dan toch (vermeld in de PR).
 */
function sanitizedPayload(payload: JsonObject, code: FormatErrorCode): SignaleringsplanPayload {
  const clean = sanitizeItems(payload as SignaleringsplanPayload)
  if (!isValidPayloadV1(clean)) throw new FormatError(code)
  return clean
}

/* ---------- envelop <-> plan ---------- */

/**
 * Alles van het document dat niet in de payload staat: id, data, kind, lock, history, comments,
 * encryption en onbekende envelopvelden (die moeten mee terug, ADR-0003 punt 5). `readOnly` reist
 * mee met de meta, zodat de schrijver een alleen-lezen plan zelf weigert, ook als een oproeper de
 * vlag van OpenedPlan vergeet (ADR-0003 punt 4).
 */
export interface PlanMeta {
  envelope: JsonObject
  readOnly: boolean
}

/** Velden die de schrijver zelf zet; ze horen niet in PlanMeta. */
const DERIVED = ['formatVersion', 'app', 'schemaVersion', 'payload'] as const

const listOf = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

const metaOf = (env: Envelope, readOnly: boolean): PlanMeta => ({
  // Een grafsteen draagt geen tekst of naam meer, ook als een ander hulpmiddel die liet staan.
  envelope: { ...omitKeys(env, DERIVED), comments: cleanComments(listOf<Comment>(env.comments)) },
  readOnly,
})

/** De bekende velden per niveau (§3.3). Al de rest is een onbekend veld (§3.5); ook samenvoegen (merge.ts) gebruikt ze. */
export const PAYLOAD_KEYS = ['kop', 'view', 'fasen', 'contacten']
export const KOP_KEYS = ['id', 'voornaam', 'achternaam', 'foto', 'opgesteldOp', 'evaluatieOp', 'opgesteldDoor']
export const FASE_KEYS = ['id', 'naam', 'toon', 'omschrijving', ...LIJSTEN]
export const ITEM_KEYS = ['id', 'html']
export const CONTACT_KEYS = ['id', 'rol', 'naam', 'telefoon', 'wanneer', 'faseIds']

const orderFase = (f: unknown) => {
  if (!isObject(f)) return f
  const lijsten = LIJSTEN.map((l) => [l, Array.isArray(f[l]) ? (f[l] as unknown[]).map((i) => (isObject(i) ? orderKeys(i, ITEM_KEYS) : i)) : f[l]] as const)
  return orderKeys({ ...f, ...Object.fromEntries(lijsten) }, FASE_KEYS)
}

/**
 * Bekende velden in de volgorde van §3.2, onbekende erachter in hun eigen volgorde (zoals
 * bestandsformaat.md §2.2). Zo is bewaren zonder wijziging byte-gelijk.
 */
function orderPayload(p: SignaleringsplanPayload): JsonObject {
  return orderKeys(
    {
      ...p,
      kop: isObject(p.kop) ? orderKeys(p.kop, KOP_KEYS) : p.kop,
      fasen: Array.isArray(p.fasen) ? p.fasen.map(orderFase) : p.fasen,
      contacten: Array.isArray(p.contacten) ? p.contacten.map((c: unknown) => (isObject(c) ? orderKeys(c, CONTACT_KEYS) : c)) : p.contacten,
    },
    PAYLOAD_KEYS,
  )
}

export interface SerializeOptions {
  /**
   * Opmerkingen, geschiedenis en slot weglaten, met een nieuwe envelop-id: de "kopie voor iemand
   * buiten het team" (#24, spec §4.1). Het plan en onbekende velden blijven.
   */
  withoutCollaboration?: boolean
}

/**
 * Plan naar `.binnenzak`-tekst.
 * - Een alleen-lezen plan (nieuwere `schemaVersion`) wordt nooit geschreven: `nieuwere-payload`.
 *   Anders zou een oudere app velden van de nieuwe versie stil overschrijven of verliezen.
 * - Saneert opnieuw: een bestand verlaat de app, dus de schrijver schrijft nooit HTML buiten de
 *   subset, ook niet als een codepad de state vervuilde (verdediging in de diepte).
 * - Ruimt geen verweesde `faseIds` op en voegt geen `view` toe (§4.2 C3, §6.1).
 * - Weigert een plan dat het schema schendt met `ongeldig`: liever een melding dan een bestand dat
 *   we zelf niet meer openen.
 */
export function serializePlan(plan: SignaleringsplanPayload, meta: PlanMeta, opts: SerializeOptions = {}): string {
  if (meta.readOnly) throw new FormatError('nieuwere-payload')
  const payload = orderPayload(sanitizeItems(plan))
  if (!isValidPayloadV1(payload) || !hasUniqueIds(payload)) throw new FormatError('ongeldig')
  const full = { ...meta.envelope, formatVersion: FORMAT_VERSION, app: APP_ID, schemaVersion: CURRENT_SCHEMA_VERSION, payload } as Envelope
  const env = opts.withoutCollaboration ? withoutCollaboration(full) : full
  // Nooit opmerkingen of namen leesbaar naast een versleutelde payload (ADR-0012).
  assertNoPlaintextCollaboration(env)
  return writeEnvelope(env)
}

/* ---------- sjablonen (spec §3.8 S2) ---------- */

export interface TemplatePlan {
  plan: SignaleringsplanPayload
  /** Een nieuwe envelop zonder payload: nieuwe id, nieuwe data, leeg, zonder onbekende velden en zonder `extra`. */
  envelope: JsonObject
  /** Minstens één persoonsveld van S1 was niet leeg. Alleen een vlag: nooit de waarde (B-16). */
  templateHadPersonalData: boolean
  /** Er stond minstens één onbekend veld in de envelop of de payload. Alleen een vlag, geen naam of aantal. */
  templateHadUnknownFields: boolean
}

const unknownKeys = (o: JsonObject, known: readonly string[]) => Object.keys(o).some((k) => !known.includes(k))

function hasUnknownFields(env: Envelope, p: SignaleringsplanPayload): boolean {
  // Na decryptEnvelope staan de velden uit `extra` (ADR-0016) gewoon op de envelop: ze tellen hier mee.
  if (unknownKeys(env, ENVELOPE_KEYS)) return true
  if (unknownKeys(p, PAYLOAD_KEYS) || unknownKeys(p.kop, KOP_KEYS)) return true
  return (
    p.fasen.some((f) => unknownKeys(f, FASE_KEYS) || LIJSTEN.some((l) => f[l].some((i) => unknownKeys(i, ITEM_KEYS)))) ||
    p.contacten.some((c) => unknownKeys(c, CONTACT_KEYS))
  )
}

const filled = (v: unknown) => v !== undefined && v !== null && v !== ''

function hasPersonalData(p: SignaleringsplanPayload): boolean {
  const k = p.kop
  return (
    [k.voornaam, k.achternaam, k.foto, k.opgesteldOp, k.evaluatieOp, k.opgesteldDoor].some(filled) ||
    p.contacten.some((c) => filled(c.naam) || filled(c.telefoon))
  )
}

/**
 * Maakt een nieuw plan uit een sjabloon (spec §3.8 S2), vóór de gebruiker iets ziet:
 * - alle id's in de payload nieuw, en de `faseIds` mee omgezet. Een verweesde `faseId` gaat niet
 *   mee: hij verwijst naar niets in het sjabloon, en een oude id zou het plan aan het sjabloon
 *   blijven koppelen;
 * - de persoonsvelden van S1 leeg (`kop.*`, `contact.naam`, `contact.telefoon`). Waarom: een sjabloon
 *   staat in een gedeelde map en elk plan erft wat erin staat (dataminimalisatie, ADR-0001, B-18);
 * - alleen de bekende velden van §3.3: geen onbekend veld op welk niveau ook, en geen `extra` uit een
 *   versleuteld sjabloon (ADR-0016). De app kan ze niet tonen, dus niemand kan nakijken of er een
 *   naam of nummer in staat; ADR-0003 punt 5 zou ze anders bij elk bewaren meenemen. Dit is een
 *   nieuw, afgeleid document (spec §12), geen bewaren van hetzelfde document;
 * - een nieuwe envelop: nieuwe id en data, geen lock, history of comments.
 * Het sjabloon zelf blijft onaangeroerd. Een sjabloon met een nieuwere versie geeft
 * `nieuwere-payload` en geen plan; een ongeldig sjabloon `ongeldig`.
 */
export function planFromTemplate(env: Envelope, now: string, newId: () => string): TemplatePlan {
  if (env.schemaVersion > CURRENT_SCHEMA_VERSION) throw new FormatError('nieuwere-payload')
  const migrated = migrate(env.schemaVersion, env.payload, newId)
  if (!isObject(migrated)) throw new FormatError('ongeldig')
  const payload = normalizePayloadView(migrated)
  if (!isValidPayloadV1(payload) || !hasUniqueIds(payload)) throw new FormatError('ongeldig')
  const src = payload as SignaleringsplanPayload

  // Map en niet een object: een id als sleutel kan zo nooit een prototype raken.
  const faseIds = new Map<string, string>()
  const kop = { id: newId(), voornaam: '', achternaam: '', foto: null, opgesteldOp: null, evaluatieOp: null, opgesteldDoor: '' }
  const item = (i: Item): Item => ({ id: newId(), html: i.html })
  const fasen: Fase[] = src.fasen.map((f) => {
    const id = newId()
    faseIds.set(f.id, id)
    return {
      id,
      naam: f.naam,
      toon: f.toon,
      ...(hasOwn(f, 'omschrijving') ? { omschrijving: f.omschrijving } : {}),
      signalen: f.signalen.map(item),
      doen: f.doen.map(item),
      nietDoen: f.nietDoen.map(item),
      triggers: f.triggers.map(item),
    }
  })
  const contacten: Contact[] = src.contacten.map((c) => ({
    id: newId(),
    rol: c.rol,
    naam: '',
    telefoon: '',
    ...(hasOwn(c, 'wanneer') ? { wanneer: c.wanneer } : {}),
    faseIds: c.faseIds.flatMap((f) => {
      const nieuw = faseIds.get(f)
      return nieuw === undefined ? [] : [nieuw]
    }),
  }))
  const fresh = { kop, ...(hasOwn(src, 'view') ? { view: src.view } : {}), fasen, contacten }
  const envelope = omitKeys(
    newEnvelope({ app: APP_ID, schemaVersion: CURRENT_SCHEMA_VERSION, id: newId(), createdAt: now, updatedAt: now, payload: null }),
    DERIVED,
  )
  return {
    plan: sanitizedPayload(fresh, 'ongeldig'),
    envelope,
    templateHadPersonalData: hasPersonalData(src),
    templateHadUnknownFields: hasUnknownFields(env, src),
  }
}

/* ---------- lezen ---------- */

export interface OpenedPlan {
  plan: SignaleringsplanPayload
  meta: PlanMeta
  /** Hogere schemaVersion dan deze app kent: bekijken en exporteren mag, wijzigen en bewaren niet. */
  readOnly: boolean
  fromTemplate: boolean
  /**
   * Het bestand was versleuteld met een wachtwoordzin. Dan vraagt elke klare uitvoer eerst een
   * bevestiging (spec §5.4). Niet gezet bij een plan uit een sjabloon: dat is een nieuw plan, en
   * §5.4 zet `encryptedOrigin` dan uit.
   */
  encrypted?: true
  /** S2: het sjabloon had persoonsgegevens; die zijn niet overgenomen. Geen waarden. */
  templateHadPersonalData: boolean
  /** S2: het sjabloon had onbekende velden; die zijn niet overgenomen. Geen namen of waarden. */
  templateHadUnknownFields: boolean
}

export interface ReadOptions {
  newId?: () => string
  now?: () => Date
}

const noTemplate = { fromTemplate: false, templateHadPersonalData: false, templateHadUnknownFields: false } as const

/** Gemeenschappelijk leespad voor een JSON-waarde die een envelop zou moeten zijn. */
export function openEnvelopeValue(value: unknown, opts: ReadOptions = {}): OpenedPlan {
  const newId = opts.newId ?? randomId
  const now = (opts.now ?? (() => new Date()))().toISOString()
  // andere-app, ongeldig, nieuwere-envelop en versleuteld komen uit core, met alleen een code.
  const env = readEnvelope(value, APP_ID)

  if (env.kind === 'template') {
    const t = planFromTemplate(env, now, newId)
    return {
      plan: t.plan,
      meta: { envelope: t.envelope, readOnly: false },
      readOnly: false,
      fromTemplate: true,
      templateHadPersonalData: t.templateHadPersonalData,
      templateHadUnknownFields: t.templateHadUnknownFields,
    }
  }

  if (env.schemaVersion > CURRENT_SCHEMA_VERSION) {
    // Alleen-lezen (ADR-0003 punt 4): niet migreren en nooit terugschrijven. Er is geen
    // normalisator voor een onbekende versie, dus we tonen alleen wat het v1-schema aanvaardt, op
    // een kopie: onbekende velden zijn daar toegelaten, en de payload zelf blijft onaangeroerd.
    // Past de payload niet in v1, dan geen plan: nooit ongevalideerde inhoud renderen.
    const copy: unknown = structuredClone(env.payload)
    if (!isObject(copy)) throw new FormatError('nieuwere-payload')
    const shown = normalizePayloadView(copy)
    if (!isValidPayloadV1(shown) || !hasUniqueIds(shown)) throw new FormatError('nieuwere-payload')
    return { plan: sanitizedPayload(shown, 'nieuwere-payload'), meta: metaOf(env, true), readOnly: true, ...noTemplate }
  }

  const migrated = migrate(env.schemaVersion, env.payload, newId)
  if (!isObject(migrated)) throw new FormatError('ongeldig')
  // Vóór het schema: een onbekende weergave kost alleen die keuze, niet het bestand (§3.3).
  const payload = normalizePayloadView(migrated)
  if (!isValidPayloadV1(payload) || !hasUniqueIds(payload)) throw new FormatError('ongeldig')
  return { plan: sanitizedPayload(payload, 'ongeldig'), meta: metaOf(env, false), readOnly: false, ...noTemplate }
}

/** Bestandstekst openen. Een BOM vooraan wordt genegeerd (bestandsformaat.md §1). */
export const openText = (text: string, opts: ReadOptions = {}): OpenedPlan => openEnvelopeValue(parseJsonText(text), opts)

/** Bestandsbytes openen: eerst de grens van 30 MB en geldige UTF-8 (B-35, bestandsformaat.md §6 en §7). */
export const openBytes = (bytes: Uint8Array, opts: ReadOptions = {}): OpenedPlan => openText(decodeFileBytes(bytes), opts)

/* ---------- versleutelde bestanden (ADR-0004, ADR-0012, ADR-0016, versleuteling.md) ---------- */

/**
 * true als openText faalde omdat het bestand versleuteld is: dan vraagt de app de zin en roept ze
 * openEncryptedText aan. Waarom via de fout: readEnvelope blijft synchroon (versleuteling.md §5.5).
 */
export const needsPassphrase = (error: unknown): boolean => error instanceof FormatError && error.code === 'versleuteld'

/**
 * Een versleuteld bestand openen met de zin. Ontsleutelen doet core (WebCrypto, AES-GCM, PBKDF2),
 * zonder eigen cryptografie. Onbekende velden naast de ciphertext vallen daar weg; die uit `extra`
 * komen terug op de envelop (ADR-0016). Daarna hetzelfde pad als elk ander bestand: wat uit de
 * ciphertext komt, is even onbetrouwbaar. De zin en de sleutel blijven nergens bewaard.
 */
export async function openEncryptedText(text: string, zin: string, opts: ReadOptions = {}): Promise<OpenedPlan> {
  const env = await decryptEnvelope(parseJsonText(text), zin, APP_ID)
  const opened = openEnvelopeValue(env, opts)
  return opened.fromTemplate ? opened : { ...opened, encrypted: true }
}

/**
 * Een `.binnenzak`-tekst uit serializePlan versleutelen met een zin. Onbekende envelopvelden gaan
 * mee in de ciphertext (`extra`, ADR-0016); leesbaar blijven alleen de velden van ADR-0012 punt 2.
 */
export async function encryptPlanText(text: string, zin: string, opts?: Parameters<typeof encryptEnvelope>[2]): Promise<string> {
  const env = readEnvelope(parseJsonText(text), APP_ID)
  // Alleen wat deze app zelf kan schrijven; een alleen-lezen plan komt hier nooit.
  if (env.schemaVersion !== CURRENT_SCHEMA_VERSION) throw new FormatError('nieuwere-payload')
  return writeEnvelope(await encryptEnvelope(env, zin, opts))
}

/* ---------- foutcodes (spec §9) ---------- */

/**
 * Foutcode van een onbekende fout; alles wat geen FormatError is, telt als `ongeldig`. De melding
 * zelf komt uit i18n (#177) en bevat nooit iets uit het bestand of uit de fout.
 */
export const errorCode = (e: unknown): FormatErrorCode => (e instanceof FormatError ? e.code : 'ongeldig')
