/*
 * Een plan maken, openen, bewaren en sluiten (#177), op de kern van #172 en de lezer van #175.
 *
 * Twee lagen:
 * - createPlanSession: zonder React, zodat de tests elke variant (onversleuteld, toestelsleutel,
 *   wachtwoordzin) kunnen doorlopen zonder UI;
 * - usePlan: een dunne hook die de toestand van de sessie aan React geeft.
 *
 * Regels die hier bewaakt worden:
 * - Alle opslag loopt via een LocalStore (lokaal, versleuteld of in het geheugen) en een
 *   FileConnector, met createDocumentPersistence voor de volgorde van bewaren, de herkomstvlag en
 *   de conflictdetectie. Geen eigen opslag, geen netwerk.
 * - Een fout gaat ongewijzigd naar de oproeper (FormatError, CryptoError of een connectorfout:
 *   alle drie met alleen een code). De UI maakt er een vaste tekst van (errorText). De log krijgt
 *   alleen `safeErrorCode`, nooit de fout zelf (ADR-0001, B-16).
 * - Geen stille klare kopie: een plan uit een versleuteld bestand gaat pas onversleuteld naar een
 *   bestand na een expliciete bevestiging (versleuteling.md §4.1, spec §5.4). De vlag staat in de
 *   lokale meta (`encryptedOrigin`), niet alleen in het geheugen.
 */
import { useSyncExternalStore } from 'react'
import { omitKeys, newEnvelope, randomId, utf8Length } from '@binnenzak/core'
import {
  CURRENT_KEY,
  ConflictError,
  NotFoundError,
  NotSupportedError,
  createDocumentPersistence,
  safeErrorCode,
  type DocumentRef,
  type FileConnector,
  type LocalStore,
} from '@binnenzak/connectors'
import {
  APP_ID,
  CURRENT_SCHEMA_VERSION,
  encryptPlanText,
  needsPassphrase,
  openEncryptedText,
  openText,
  serializePlan,
  type OpenedPlan,
  type PlanMeta,
} from './format/signaleringsplan'
import { TONEN, type Fase, type SignaleringsplanPayload } from './format/types'
import { activeLink, canLinkOpenedFile, type FileLink } from './storage'

/** Een vaste bewerking voor de log, nooit inhoud of een id (ADR-0001). */
export type PlanLogOp = 'starten' | 'lokaal-bewaren' | 'herkomst-lezen'

/** Vanaf deze grootte waarschuwt de app (`groot`, bestandsformaat.md §6, spec §3.4). */
export const GROOT_BYTES = 5_000_000

/**
 * Voorgestelde bestandsnamen. Waarom altijd neutraal en nooit met de voornaam: een bestandsnaam
 * blijft zichtbaar in Downloads, in een mail en in de cloud, ook bij een versleuteld bestand
 * (ADR-0012 punt 2, spec §5.4 en §11.4 punt 8). De voornaam bij een onversleuteld bestand
 * (§13.1 vraag 5) komt met de editor; tot dan is neutraal de veilige keuze.
 */
export const FILE_NAME = 'signaleringsplan.binnenzak'
export const ENCRYPTED_FILE_NAME = 'signaleringsplan-versleuteld.binnenzak'

export interface PlanDoc {
  plan: SignaleringsplanPayload
  meta: PlanMeta
  /** Nieuwere schemaVersion: bekijken mag, wijzigen en bewaren niet (ADR-0003 punt 4). */
  readOnly: boolean
  /**
   * Het plan kwam uit een versleuteld bestand. Steunt na een herstart op de meta `encryptedOrigin`
   * (fail-closed bij een leesfout), niet alleen op het geheugen (versleuteling.md §11 punt 16).
   */
  encryptedOrigin: boolean
}

/** Waarom er niet automatisch lokaal bewaard wordt, of null als dat wel gebeurt. */
export type LocalBlock = null | 'conflict' | 'onleesbaar' | 'mislukt'

export interface PlanSnapshot {
  doc: PlanDoc | null
  /** Er wacht een versleuteld bestand op de wachtwoordzin. Alleen een vlag, nooit de tekst. */
  awaitingPassphrase: boolean
  local: 'idle' | 'bezig' | 'bewaard'
  localBlock: LocalBlock
  savedAt: Date | null
}

export type OpenOutcome =
  | { kind: 'geopend'; doc: PlanDoc; templateHadPersonalData: boolean; templateHadUnknownFields: boolean; groot: boolean }
  | { kind: 'wachtwoordzin' }

export type SaveOutcome = { kind: 'bewaard'; ref: DocumentRef; native: boolean } | { kind: 'bevestiging-nodig' }

export interface PlanSessionDeps {
  /** De lokale opslag: versleuteld IndexedDB (`personal`) of geheugen (`shared`), zie storage.ts. */
  store: LocalStore
  files: FileConnector
  /** Alleen een vaste bewerking en een code (`safeErrorCode`), nooit een fout of inhoud. */
  log?: (op: PlanLogOp, code: string) => void
  /** Teksten voor een nieuw plan (i18n, B-07). */
  newPlanTexts: { fasen: readonly { naam: string; omschrijving: string }[] }
  now?: () => Date
  newId?: () => string
  /**
   * Mag "Bewaren als bestand" een download maken (de terugval met <a download> van B-06 in Safari,
   * iPad en Firefox)? Standaard ja. In de modus `shared` nee (ADR-0007, spec §5.4): een download
   * blijft in de map Downloads staan, die de app niet kan wissen, en de waarschuwing daarvoor komt
   * pas met #188. De File System Access API schrijft rechtstreeks naar een bestand dat de gebruiker
   * zelf kiest en blijft dus toegestaan.
   */
  allowDownloads?: boolean
}

export interface PlanSession {
  snapshot(): PlanSnapshot
  subscribe(listener: () => void): () => void
  /**
   * Kan "Bewaren als bestand" (ook versleuteld) hier gebeuren? Nee als downloads niet mogen en de
   * browser alleen de terugval met een download kent. De UI verbergt de knoppen dan.
   */
  canSaveToFile(): boolean
  /** Opent het plan dat lokaal bewaard is, of null als er geen is. */
  start(): Promise<PlanDoc | null>
  /** Staat er lokaal een plan (ook als het nu niet open is)? */
  hasStored(): Promise<boolean>
  /** Een nieuw plan met drie fasen (spec §2.2). Vervangt het lokaal bewaarde plan. */
  newPlan(): PlanDoc
  /** Zet een gewijzigd plan (de editor, later) en bewaart het lokaal. */
  update(plan: SignaleringsplanPayload): void
  openFile(): Promise<OpenOutcome>
  openWithPassphrase(zin: string): Promise<OpenOutcome & { kind: 'geopend' }>
  cancelPassphrase(): void
  /** Versleutelt het plan met een zin (PBKDF2, 600 000 iteraties) en geeft de bestandstekst. */
  encryptForFile(zin: string): Promise<string>
  /** Schrijft een tekst uit encryptForFile weg als nieuw bestand. Binnen de klik (gebruikersgebaar). */
  writeEncryptedFile(text: string): Promise<SaveOutcome & { kind: 'bewaard' }>
  /**
   * Bewaren als bestand. Met `passphrase`: versleuteld. Zonder: klare tekst, maar bij een plan uit
   * een versleuteld bestand alleen met `plainConfirmed` (anders `bevestiging-nodig`). `asNew`: niet
   * terugschrijven naar het gekoppelde bestand (na een conflict, of als het bestand weg is).
   */
  saveToFile(opts?: { passphrase?: string; plainConfirmed?: boolean; asNew?: boolean }): Promise<SaveOutcome>
  /** Wacht tot het lokaal bewaren klaar is en sluit het plan. Het bewaarde plan blijft staan. */
  close(): Promise<void>
  flush(): Promise<void>
}

/** Een geldige lege envelop zonder payload, zoals planFromTemplate in de lezer ze maakt. */
function freshMeta(id: string, now: string): PlanMeta {
  const env = newEnvelope({ app: APP_ID, schemaVersion: CURRENT_SCHEMA_VERSION, id, createdAt: now, updatedAt: now, payload: null })
  return { envelope: omitKeys(env, ['formatVersion', 'app', 'schemaVersion', 'payload']), readOnly: false }
}

const docId = (doc: PlanDoc): string => doc.meta.envelope.id as string

export function createPlanSession(deps: PlanSessionDeps): PlanSession {
  const { store, files } = deps
  const log = deps.log ?? (() => {})
  const now = deps.now ?? (() => new Date())
  const newId = deps.newId ?? randomId
  const persistence = createDocumentPersistence({
    store,
    recordName: APP_ID,
    log: (_op, code) => log('herkomst-lezen', code),
  })

  let state: PlanSnapshot = { doc: null, awaitingPassphrase: false, local: 'idle', localBlock: null, savedAt: null }
  const listeners = new Set<() => void>()
  /** De tekst van een versleuteld bestand tot de zin er is. Nooit gelogd of getoond. */
  let pendingEncrypted: string | null = null
  /** Het bestand waarnaar "Bewaren als bestand" terugschrijft (alleen met de File System Access API). */
  let link: FileLink | null = null

  const set = (patch: Partial<PlanSnapshot>) => {
    state = { ...state, ...patch }
    for (const l of [...listeners]) l()
  }

  /**
   * Lokaal bewaren via de wachtrij van createDocumentPersistence: één bewerking tegelijk, de
   * nieuwste wint, en een conflict met een ander tabblad stopt alles (ADR-0006).
   * Een alleen-lezen plan wordt nooit bewaard. Na een onleesbaar bewaard plan ook niet: dan zou het
   * nieuwe plan het oude record (dat we niet konden lezen) vervangen of een conflict geven.
   */
  function persist(doc: PlanDoc) {
    if (doc.readOnly || state.localBlock === 'onleesbaar' || state.localBlock === 'conflict') return
    set({ local: 'bezig' })
    persistence.schedule(async () => {
      try {
        const text = serializePlan(doc.plan, doc.meta)
        const id = docId(doc)
        const ref = await persistence.save(text, { id, origin: doc.encryptedOrigin ? id : undefined })
        set({ local: 'bewaard', localBlock: null, savedAt: ref.updatedAt ? new Date(ref.updatedAt) : now() })
      } catch (error) {
        // Nooit de fout zelf: alleen de code (ADR-0001). De wachtrij mag nooit verwerpen, anders
        // valt elke volgende bewaring stil weg.
        log('lokaal-bewaren', safeErrorCode(error))
        set({ local: 'idle', localBlock: error instanceof ConflictError ? 'conflict' : 'mislukt' })
      }
    })
  }

  function adoptOpened(opened: OpenedPlan, encryptedOrigin: boolean): PlanDoc {
    const doc: PlanDoc = { plan: opened.plan, meta: opened.meta, readOnly: opened.readOnly, encryptedOrigin }
    set({ doc, awaitingPassphrase: false })
    persist(doc)
    return doc
  }

  const outcome = (doc: PlanDoc, opened: OpenedPlan, text: string): OpenOutcome & { kind: 'geopend' } => ({
    kind: 'geopend',
    doc,
    templateHadPersonalData: opened.templateHadPersonalData,
    templateHadUnknownFields: opened.templateHadUnknownFields,
    groot: utf8Length(text) >= GROOT_BYTES,
  })

  // Op feature-detectie van de connector, nooit op de user-agent (B-06): `native` betekent dat elke
  // save via de File System Access API naar een gekozen bestand gaat, nooit via <a download>.
  const canSaveToFile = () => deps.allowDownloads !== false || files.capabilities().native === true

  async function writeFile(text: string, encrypted: boolean, asNew = false): Promise<SaveOutcome & { kind: 'bewaard' }> {
    // Vangnet onder de UI, die de knoppen al verbergt: één plek waarlangs elk bestand naar buiten
    // gaat, zodat ook een latere knop of een melding met 'Bewaar als nieuw bestand' in `shared`
    // geen download kan maken. Fail-closed, vóór er iets naar de connector gaat.
    if (!canSaveToFile()) throw new NotSupportedError()
    const doc = state.doc
    const target = doc && !encrypted && !asNew ? activeLink(link, docId(doc), files) : null
    // Terugschrijven alleen met de etag van de laatste keer (geen blind overschrijven). Een
    // versleuteld bestand wordt altijd een nieuw bestand: het mag nooit een klaar bestand vervangen
    // dat iemand anders verwacht, of omgekeerd.
    const ref = target
      ? await files.save(text, { ref: target, ifMatch: target.etag })
      : await files.save(text, { name: encrypted ? ENCRYPTED_FILE_NAME : FILE_NAME })
    if (doc && !encrypted && files.hasHandle(ref)) link = { ref, docId: docId(doc) }
    return { kind: 'bewaard', ref, native: files.hasHandle(ref) }
  }

  function currentText(): string {
    const doc = state.doc
    // Een plan uit een nieuwere versie wordt nooit geschreven; serializePlan weigert het ook zelf.
    if (!doc) throw new NotFoundError()
    return serializePlan(doc.plan, doc.meta)
  }

  const session: PlanSession = {
    snapshot: () => state,
    canSaveToFile,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    async start() {
      const id = await store.getMeta(CURRENT_KEY)
      if (typeof id !== 'string') return null
      let stored
      try {
        stored = await persistence.openStored(id)
      } catch (error) {
        if (error instanceof NotFoundError) return null
        throw error
      }
      let opened: OpenedPlan
      try {
        opened = openText(stored.text)
      } catch (error) {
        // Het bewaarde plan is niet te lezen. Waarom niets meer automatisch bewaren: het volgende
        // plan zou dat record vervangen (gegevensverlies) of een conflict geven. Herstel via een
        // kopie in de back-ups komt met #178.
        log('starten', safeErrorCode(error))
        set({ localBlock: 'onleesbaar' })
        throw error
      }
      // Fail-closed: een leesfout van de vlag geeft het id terug, dus "uit een versleuteld bestand".
      const origin = await persistence.readOrigin(id)
      persistence.adopt(stored.ref, origin)
      const doc: PlanDoc = { plan: opened.plan, meta: opened.meta, readOnly: opened.readOnly, encryptedOrigin: origin === id }
      link = null
      set({ doc, local: 'bewaard', savedAt: stored.ref.updatedAt ? new Date(stored.ref.updatedAt) : null })
      return doc
    },

    async hasStored() {
      return typeof (await store.getMeta(CURRENT_KEY)) === 'string'
    },

    newPlan() {
      const at = now().toISOString()
      // De eerste drie tonen in de vaste volgorde (spec §2.2): groen, oranje, rood.
      const fasen: Fase[] = deps.newPlanTexts.fasen.slice(0, 3).map((f, i) => ({
        id: newId(),
        naam: f.naam,
        toon: TONEN[i],
        omschrijving: f.omschrijving,
        signalen: [],
        doen: [],
        nietDoen: [],
        triggers: [],
      }))
      const plan: SignaleringsplanPayload = { kop: { id: newId(), voornaam: '' }, fasen, contacten: [] }
      const doc: PlanDoc = { plan, meta: freshMeta(newId(), at), readOnly: false, encryptedOrigin: false }
      pendingEncrypted = null
      link = null
      set({ doc, awaitingPassphrase: false })
      persist(doc)
      return doc
    },

    update(plan) {
      const doc = state.doc
      if (!doc || doc.readOnly) return
      const next: PlanDoc = { ...doc, plan, meta: { ...doc.meta, envelope: { ...doc.meta.envelope, updatedAt: now().toISOString() } } }
      set({ doc: next })
      persist(next)
    },

    async openFile() {
      const { ref, text } = await files.open()
      let opened: OpenedPlan
      try {
        opened = openText(text)
      } catch (error) {
        if (!needsPassphrase(error)) throw error
        // De ciphertext blijft alleen in het geheugen tot de zin er is; nooit in opslag of log.
        pendingEncrypted = text
        set({ awaitingPassphrase: true })
        return { kind: 'wachtwoordzin' }
      }
      pendingEncrypted = null
      // Een gewoon onversleuteld bestand of een sjabloon zet de herkomstvlag uit (spec §5.4).
      const doc = adoptOpened(opened, false)
      link = canLinkOpenedFile(text, opened) && files.hasHandle(ref) ? { ref, docId: docId(doc) } : null
      return outcome(doc, opened, text)
    },

    async openWithPassphrase(zin) {
      const text = pendingEncrypted
      if (text === null) throw new NotFoundError()
      // Een verkeerde zin geeft een CryptoError `verkeerde-zin`; de tekst blijft dan staan, zodat
      // de dialoog opnieuw kan vragen (versleuteling.md §6: geen limiet, een aanval kan toch offline).
      const opened = await openEncryptedText(text, zin)
      pendingEncrypted = null
      link = null
      // Een plan uit een versleuteld sjabloon is een nieuw plan: geen herkomstvlag (spec §5.4).
      const doc = adoptOpened(opened, opened.encrypted === true)
      return outcome(doc, opened, text)
    },

    cancelPassphrase() {
      pendingEncrypted = null
      set({ awaitingPassphrase: false })
    },

    async encryptForFile(zin) {
      return encryptPlanText(currentText(), zin)
    },

    writeEncryptedFile: (text) => writeFile(text, true),

    async saveToFile(opts = {}) {
      // Al vóór het versleutelen: anders draait PBKDF2 voor een bestand dat er nooit komt.
      if (!canSaveToFile()) throw new NotSupportedError()
      if (opts.passphrase !== undefined) return writeFile(await session.encryptForFile(opts.passphrase), true)
      const doc = state.doc
      // Geen stille klare kopie (versleuteling.md §4.1): eerst een bevestiging.
      if (doc?.encryptedOrigin && !opts.plainConfirmed) return { kind: 'bevestiging-nodig' }
      return writeFile(currentText(), false, opts.asNew)
    },

    async close() {
      await persistence.flush()
      pendingEncrypted = null
      link = null
      set({ doc: null, awaitingPassphrase: false })
    },

    flush: () => persistence.flush(),
  }
  return session
}

/** De toestand van de sessie voor React. */
export function usePlan(session: PlanSession): PlanSnapshot {
  return useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot)
}
