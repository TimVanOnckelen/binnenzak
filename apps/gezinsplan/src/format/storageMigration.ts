/*
 * Start van de app: welk plan staat er op dit toestel, en de eenmalige verhuis van localStorage
 * naar IndexedDB (#11; spec docs/specs/bestandsformaat.md §5.1).
 *
 * Waarom weg uit localStorage: ±5 miljoen tekens quota, geen transacties en geen bescherming
 * tegen twee tabbladen die elkaar overschrijven. IndexedDB heeft dat wel (ADR-0002).
 *
 * Regels die boven alles gaan:
 * 1. Er gaat niets verloren. De volgorde is: eerst naar IndexedDB (document, back-ups en de
 *    marker in één transactie), teruglezen ter controle, en pas daarna localStorage wissen.
 *    Faalt een stap, dan blijft localStorage onaangeroerd en probeert de volgende start opnieuw.
 * 2. Een document dat deze versie niet mag overschrijven (nieuwer of versleuteld), verhuist
 *    byte-gelijk en blijft geblokkeerd.
 * 3. Een onleesbaar document wordt nooit door de autosave overschreven (opvolgpunt #10/PR #72):
 *    het gaat ongewijzigd naar de back-ups, in dezelfde transactie waarin het uit `documents`
 *    verdwijnt. Lukt dat niet, dan blijft de autosave uit.
 *
 * Privacy (ADR-0001): we loggen alleen een fouttype of foutcode, nooit inhoud. Een SyntaxError
 * van JSON.parse citeert een stuk van het plan.
 */
import { FormatError, isCryptoError, isFormatError, isUuid, type FormatErrorCode } from '@binnenzak/core'
import { NotFoundError, type BackupRecord, type DocumentRef, type LocalStore } from '@binnenzak/connectors'
import { openEnvelopeValue, openLegacyPlan, type OpenedPlan, type ReadOptions } from './gezinsplan'
import { recordErrorCode } from '../diagnose'

/** Oude sleutels in localStorage. Sinds #11 alleen nog gelezen (eenmalig) en gewist. */
export const DOCUMENT_KEY = 'gezinsplan_document'
export const LEGACY_KEY = 'gezinsplan_autosave'

/** Meta-sleutels in IndexedDB. */
export const CURRENT_KEY = 'current'
export const MIGRATED_KEY = 'migratedFromLocalStorage'

/** Naam van het record. Bewust niet de naam van het kind: die hoort niet in metadata. */
export const RECORD_NAME = 'gezinsplan'

/** Reden voor een back-up van de oude sleutel naast een geldig document: geen fout, een restant. */
export const OLD_KEY_REASON = 'oude-sleutel'

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * Een kopie in de back-ups (iets dat de app niet kon openen, of een restant van een oudere
 * versie). De gebruiker kan ze als bestand bewaren en verwijderen.
 */
export interface Recovered {
  /** Id in de back-ups; ontbreekt alleen als de back-ups niet gelezen konden worden. */
  id?: number
  text: string
  /** Een FormatError-code of OLD_KEY_REASON, nooit inhoud. */
  reason: string
}

export type StartState =
  | { kind: 'empty'; recovered: Recovered[] }
  | { kind: 'loaded'; opened: OpenedPlan; ref: DocumentRef; recovered: Recovered[] }
  /**
   * Er staat een document dat deze versie niet mag overschrijven (nieuwer, versleuteld vóór #12,
   * of onleesbaar en niet te verplaatsen). De autosave moet uit blijven tot de gebruiker wist.
   */
  | { kind: 'blocked'; code: FormatErrorCode; opened?: OpenedPlan; ref?: DocumentRef; recovered: Recovered[] }
  /**
   * IndexedDB is niet bruikbaar (privémodus, quota, …). Een plan uit localStorage wordt getoond
   * maar niet gewist; automatisch bewaren kan niet.
   */
  | {
      kind: 'unavailable'
      name: string
      opened?: OpenedPlan
      recovered: Recovered[]
      /**
       * Kan er (nog) inhoud van een plan op dit toestel staan? Alleen false als localStorage leeg is
       * én IndexedDB aantoonbaar geen documenten of back-ups bevat. Bij twijfel true.
       */
      deviceContent: boolean
    }

export interface StartOptions extends ReadOptions {
  /** Schrijft een plan als envelop-tekst. Geïnjecteerd, zodat deze module de store niet kent. */
  serialize: (opened: OpenedPlan) => string
}

/** Naam van een fout, zonder boodschap: DOMException is niet overal een Error-subklasse. */
export const errorName = (error: unknown): string => {
  if (isFormatError(error) || isCryptoError(error)) return error.code
  const name = (error as { name?: unknown } | null)?.name
  // Zelfde allowlist als toConnectorError: een eigen `name` kan in theorie inhoud bevatten (ADR-0001).
  return typeof name === 'string' && /^[A-Za-z]{1,64}$/.test(name) ? name : 'onbekende fout'
}

/** Naam van een fout én onthouden voor het diagnoserapport (#30). Eén keer per fout, op de logplek. */
export const reportError = (error: unknown): string => {
  const code = errorName(error)
  recordErrorCode(code)
  return code
}

/**
 * Codes waarbij het bewaarde document niet overschreven mag worden. `versleuteld` blijft erbij
 * (versleuteling.md §5.5): lokaal bewaren we met de toestelsleutel, nooit als versleutelde
 * envelop. Staat er toch een, dan is ze van elders en mag de autosave ze niet overschrijven.
 */
const PROTECTED: ReadonlySet<FormatErrorCode> = new Set(['nieuwere-envelop', 'versleuteld', 'nieuwere-payload'])

type Classified =
  | { kind: 'valid'; opened: OpenedPlan }
  | { kind: 'protected'; code: FormatErrorCode; opened?: OpenedPlan }
  | { kind: 'broken'; code: FormatErrorCode }

function parseStored(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new FormatError('geen-json')
  }
}

/** Een bewaarde envelop lezen en indelen. Logt alleen de foutcode. */
function classify(text: string, opts: ReadOptions): Classified {
  try {
    const opened = openEnvelopeValue(parseStored(text), opts)
    // Een nieuwere schemaVersion: tonen mag, overschrijven niet (spec §4).
    if (opened.readOnly) return { kind: 'protected', code: 'nieuwere-payload', opened }
    return { kind: 'valid', opened }
  } catch (error) {
    const code = isFormatError(error) ? error.code : 'ongeldig'
    console.error('Kon het bewaarde plan niet laden:', reportError(error))
    return PROTECTED.has(code) ? { kind: 'protected', code } : { kind: 'broken', code }
  }
}

/** Het id van een envelop die we niet volledig kunnen lezen (nieuwer of versleuteld). */
function envelopeId(text: string): string {
  try {
    const id = (JSON.parse(text) as { id?: unknown } | null)?.id
    if (isUuid(id)) return id
  } catch {
    // Geen JSON: dan kiezen we zelf een id.
  }
  return crypto.randomUUID()
}

interface MigrationPlan {
  primary?: { text: string; id: string; classified: Exclude<Classified, { kind: 'broken' }> }
  backups: Recovered[]
}

/** Puur: wat er uit localStorage naar IndexedDB moet. Schrijft niets. */
function planMigration(doc: string | null, legacy: string | null, opts: StartOptions): MigrationPlan {
  const backups: Recovered[] = []
  let primary: MigrationPlan['primary']
  if (doc !== null) {
    const c = classify(doc, opts)
    // Byte-gelijk: ook een nieuwer document blijft precies wat het was.
    if (c.kind === 'broken') backups.push({ text: doc, reason: c.code })
    else primary = { text: doc, id: c.kind === 'valid' ? c.opened.plan.id : envelopeId(doc), classified: c }
  }
  if (legacy !== null) {
    if (primary) {
      // Een restant naast een geldig document: geen fout, maar ook niet zomaar weggooien.
      backups.push({ text: legacy, reason: OLD_KEY_REASON })
    } else {
      try {
        const opened = openLegacyPlan(parseStored(legacy), opts)
        primary = { text: opts.serialize(opened), id: opened.plan.id, classified: { kind: 'valid', opened } }
      } catch (error) {
        // Spec §5.1 stap 5: misschien kan een mens het nog redden. Vroeger bleef het in
        // localStorage staan; nu als back-up in IndexedDB, zodat er geen inhoud meer in
        // localStorage achterblijft.
        console.error('Kon het oude plan niet omzetten:', reportError(error))
        backups.push({ text: legacy, reason: isFormatError(error) ? error.code : 'ongeldig' })
      }
    }
  }
  return { primary, backups }
}

function removeLeftovers(storage: StorageLike) {
  for (const key of [DOCUMENT_KEY, LEGACY_KEY]) {
    try {
      storage.removeItem(key)
    } catch {
      // Niets aan te doen; de volgende start probeert opnieuw. Inhoud lezen doen we niet.
    }
  }
}

/**
 * Is IndexedDB aantoonbaar leeg (geen documenten, geen back-ups)? Elke fout telt als "misschien
 * niet leeg". Waarom zo streng: de melding zonder wis-verwijzing zegt dat er niets van het plan
 * achterblijft. Op een gedeelde pc mag dat nooit vals geruststellen (ADR-0007, ADR-0001): de
 * toestand 'unavailable' ontstaat ook als IndexedDB wel inhoud bevat maar `open` of `getMeta`
 * faalt (bv. UnknownError, QuotaExceededError of InvalidStateError na de migratie).
 */
async function idbKnownEmpty(store: LocalStore): Promise<boolean> {
  try {
    const [refs, backups] = await Promise.all([store.list(), store.listBackups()])
    return refs.length === 0 && backups.length === 0
  } catch {
    return false
  }
}

/** Wat we zonder IndexedDB nog kunnen tonen: het plan uit localStorage, alleen in het geheugen. */
async function unavailable(error: unknown, storage: StorageLike, store: LocalStore, opts: StartOptions): Promise<StartState> {
  const name = errorName(error)
  recordErrorCode(name)
  console.error('Lokale opslag niet beschikbaar:', name)
  let opened: OpenedPlan | undefined
  // Wat er echt in localStorage staat, ook als het onleesbaar of nieuwer is: alleen de aanwezigheid.
  // Kunnen we localStorage niet lezen, dan weten we het niet, en gaan we uit van inhoud.
  let localContent = true
  try {
    localContent = storage.getItem(DOCUMENT_KEY) !== null || storage.getItem(LEGACY_KEY) !== null
  } catch {
    // Zie hierboven: bij twijfel blijft de wis-verwijzing in de melding.
  }
  try {
    const c = planMigration(storage.getItem(DOCUMENT_KEY), storage.getItem(LEGACY_KEY), opts).primary?.classified
    if (c?.kind === 'valid') opened = c.opened
  } catch (e) {
    console.error('Kon het bewaarde plan niet lezen:', reportError(e))
  }
  const deviceContent = localContent || !(await idbKnownEmpty(store))
  return { kind: 'unavailable', name, opened, recovered: [], deviceContent }
}

const refFor = (store: LocalStore, id: string): DocumentRef => ({ connector: store.id, id, name: RECORD_NAME, etag: '' })

/** Het lopende document uit de lokale opslag lezen (stap 3 van het bouwplan). */
async function loadCurrent(store: LocalStore, storage: StorageLike, opts: StartOptions, recovered: Recovered[]): Promise<StartState> {
  let opened: { ref: DocumentRef; text: string }
  try {
    let id = await store.getMeta(CURRENT_KEY)
    if (typeof id !== 'string') {
      // Zou niet mogen (alles gebeurt atomair), maar een document zonder `current` mag niet
      // onzichtbaar blijven staan terwijl de app leeg start: neem het recentste.
      const refs = await store.list()
      if (refs.length === 0) return { kind: 'empty', recovered }
      const latest = refs.reduce((a, b) => ((b.updatedAt ?? '') > (a.updatedAt ?? '') ? b : a))
      await store.setMeta({ [CURRENT_KEY]: latest.id })
      id = latest.id
    }
    opened = await store.open(refFor(store, id as string))
  } catch (error) {
    if (error instanceof NotFoundError) {
      await store.setMeta({ [CURRENT_KEY]: undefined }).catch(() => {})
      return { kind: 'empty', recovered }
    }
    return unavailable(error, storage, store, opts)
  }

  const c = classify(opened.text, opts)
  if (c.kind === 'valid') return { kind: 'loaded', opened: c.opened, ref: opened.ref, recovered }
  if (c.kind === 'protected') return { kind: 'blocked', code: c.code, opened: c.opened, ref: opened.ref, recovered }
  try {
    await store.moveToBackup(opened.ref, c.code, [CURRENT_KEY])
    return { kind: 'empty', recovered: [...recovered, { text: opened.text, reason: c.code }] }
  } catch (error) {
    // Het enige exemplaar staat er nog: dan mag de autosave het zeker niet overschrijven.
    console.error('Back-up van het bewaarde plan mislukt:', reportError(error))
    return { kind: 'blocked', code: 'ongeldig', ref: opened.ref, recovered }
  }
}

/**
 * Een mislukte migratie terugdraaien (#76): het record, de meta en de back-ups van déze poging
 * verdwijnen weer, zodat de volgende start schoon opnieuw begint en localStorage de enige bron
 * blijft.
 *
 * Waarom zo voorzichtig: zodra `saveAtomic` slaagde, staat de marker en kan een ander tabblad al
 * gestart zijn. Dat tabblad wist dan de restanten in localStorage en kan het plan intussen bewaard
 * hebben. Vanaf dan zijn het record en de back-ups misschien de enige kopie. Daarom:
 * - Record en meta gaan samen terug, in één transactie, en alleen als het record nog de etag van
 *   deze poging heeft (`remove` met etag) én de meta nog van deze poging is (`metaEquals`). Zo
 *   verdwijnt nooit een tussentijdse save van een ander tabblad, en blijft er nooit een record
 *   zonder meta of meta zonder record achter door deze stap.
 * - Faalt dat, dan kijken we één keer (`list`) of het record nog van deze poging is. Kunnen we dat
 *   niet nagaan, of hoort het record niet meer bij ons (andere etag, of al weg), dan raken we
 *   niets aan: geen record, geen meta, geen back-ups.
 * - De back-ups van deze poging ruimen we alleen op als het record door deze poging verwijderd is.
 *   Anders kunnen ze, met een lege localStorage, de enige kopie zijn. Te veel back-ups laten staan
 *   is herstelbaar (de gebruiker ziet ze bij elke start); te veel wissen niet.
 */
async function rollbackMigration(
  store: LocalStore,
  ref: DocumentRef,
  added: { text: string; reason: string }[],
  before: ReadonlySet<number>,
) {
  const undo = () =>
    store
      .commit({
        remove: [{ id: ref.id, etag: ref.etag }],
        meta: { [MIGRATED_KEY]: undefined, [CURRENT_KEY]: undefined },
        metaEquals: { [MIGRATED_KEY]: true, [CURRENT_KEY]: ref.id },
      })
      .then(
        () => true,
        () => false,
      )
  let removed = await undo()
  if (!removed) {
    const refs = await store.list().catch(() => null)
    if (!refs) return
    const present = refs.find((r) => r.id === ref.id)
    if (!present || present.etag !== ref.etag) return
    // Nog van deze poging: één herhaling (bv. na een tijdelijke fout). Dezelfde voorwaarden, dus
    // een save of meta-wijziging van een ander tabblad tussen `list` en hier blijft staan.
    removed = await undo()
  }
  if (!removed) return
  try {
    for (const b of await store.listBackups()) {
      if (!before.has(b.id) && added.some((a) => a.text === b.text && a.reason === b.reason)) await store.deleteBackup(b.id)
    }
  } catch {
    // De dedupe bij de volgende start voorkomt dat het er meer worden.
  }
}

/**
 * Bepaalt bij de start welk plan de app toont. Idempotent: na een geslaagde migratie staat de
 * marker, en leest een volgende start localStorage niet meer (restanten worden ongelezen gewist).
 *
 * `recovered` bevat álle back-ups op dit toestel, niet alleen die van deze start. Waarom: een
 * back-up is een kopie van persoonsgegevens. Die mag niet onzichtbaar blijven staan nadat de
 * melding één keer gesloten werd (ADR-0001 dataminimalisatie, ADR-0007 gedeelde pc). Zo ziet de
 * gebruiker ze bij elke start tot ze ze bewaart en verwijdert, of alles wist.
 */
export async function startFromStores(storage: StorageLike, store: LocalStore, opts: StartOptions): Promise<StartState> {
  const state = await start(storage, store, opts)
  if (state.kind === 'unavailable') return state
  try {
    const all = await store.listBackups()
    return { ...state, recovered: all.map((b) => ({ id: b.id, text: b.text, reason: b.reason })) }
  } catch (error) {
    // Dan tonen we wat deze start zelf opleverde (zonder id: niet te verwijderen via de melding).
    console.error('Kon de back-ups niet lezen:', reportError(error))
    return state
  }
}

async function start(storage: StorageLike, store: LocalStore, opts: StartOptions): Promise<StartState> {
  let migrated: unknown
  try {
    migrated = await store.getMeta(MIGRATED_KEY)
  } catch (error) {
    return unavailable(error, storage, store, opts)
  }
  if (migrated) {
    // Restanten van een oudere versie (na een rollback) of van een ander tabblad: niet lezen.
    removeLeftovers(storage)
    return loadCurrent(store, storage, opts, [])
  }

  const plan = planMigration(storage.getItem(DOCUMENT_KEY), storage.getItem(LEGACY_KEY), opts)
  const meta = { [MIGRATED_KEY]: true }
  let ref: DocumentRef | undefined
  // Back-ups die al bestaan (een eerdere, teruggedraaide poging): niet nog eens toevoegen, zodat
  // een herhaalde start geen kopieën opstapelt (#76). `before` dient om bij een terugdraaiing
  // precies de back-ups van déze poging weer te verwijderen.
  // Faalt het lezen van de back-ups, dan voegen we er geen toe (we kunnen niet dedupliceren) en
  // laten we localStorage staan: de inhoud verdwijnt dus niet, en de volgende start probeert opnieuw.
  let existing: BackupRecord[]
  try {
    existing = await store.listBackups()
  } catch (error) {
    if (plan.backups.length > 0) return unavailable(error, storage, store, opts)
    existing = []
  }
  const before = new Set(existing.map((b) => b.id))
  plan.backups = plan.backups.filter((b) => !existing.some((e) => e.text === b.text && e.reason === b.reason))
  try {
    if (plan.primary) {
      const { text, id } = plan.primary
      ref = await store.saveAtomic(
        text,
        { id, name: RECORD_NAME },
        { meta: { ...meta, [CURRENT_KEY]: id }, backups: plan.backups, metaAbsent: [MIGRATED_KEY] },
      )
      // Teruglezen vóór we localStorage wissen: pas als het er echt staat, mag het oude weg.
      const back = await store.open(ref).catch(() => null)
      if (back?.text !== text) {
        await rollbackMigration(store, ref, plan.backups, before)
        throw { name: 'ReadbackMismatch' }
      }
    } else {
      await store.commit({ meta, backups: plan.backups, metaAbsent: [MIGRATED_KEY] })
    }
  } catch (error) {
    // Een ander tabblad migreerde net (metaAbsent gaf een conflict): dan is alles al gebeurd.
    if (await store.getMeta(MIGRATED_KEY).catch(() => false)) {
      removeLeftovers(storage)
      return loadCurrent(store, storage, opts, [])
    }
    return unavailable(error, storage, store, opts)
  }

  removeLeftovers(storage)
  const recovered = plan.backups
  if (!plan.primary || !ref) return { kind: 'empty', recovered }
  const c = plan.primary.classified
  // Direct uit de migratie, niet opnieuw ingelezen: zo blijft bv. het aantal verwijderde
  // externe afbeeldingen uit een oude autosave bekend voor de melding (#4).
  if (c.kind === 'valid') return { kind: 'loaded', opened: c.opened, ref, recovered }
  return { kind: 'blocked', code: c.code, opened: c.opened, ref, recovered }
}
