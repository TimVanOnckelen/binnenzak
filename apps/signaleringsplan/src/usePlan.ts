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
 * - Geschiedenis en opmerkingen (#178, spec §5.1): elke bewerking krijgt een vaste zin uit
 *   collab.ts, nooit inhoud. De naam van de auteur leeft alleen in het geheugen van deze sessie
 *   (nooit in localStorage, ADR-0007) en komt als `by` in het document.
 * - Ongedaan maken (#178): de stapels bevatten volledige PlanDoc's (plan, meta, herkomst en de
 *   voorbeeldvlag). Zo brengt ongedaan maken ook de geschiedenisregel en de herkomstvlag terug,
 *   zoals in Gezinsplan, en kan een teruggehaald voorbeeld nooit bewaard worden.
 *   Uitzondering: een verwijderde opmerking komt nooit terug; ze is geen undo-stap en wordt ook
 *   in de stapels een grafsteen (ADR-0001).
 * - Het voorbeeld (#178) wordt nooit bewaard: niet lokaal, niet na ongedaan maken, niet als bestand.
 */
import { useLayoutEffect, useSyncExternalStore } from 'react'
import {
  codePoints,
  newComment,
  omitKeys,
  newEnvelope,
  randomId,
  removeComment,
  setCommentResolved,
  utf8Length,
  type Comment,
  type Envelope,
  type PeekResult,
} from '@binnenzak/core'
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
  planFromTemplate,
  serializePlan,
  type OpenedPlan,
  type PlanMeta,
} from './format/signaleringsplan'
import { TONEN, type Fase, type SignaleringsplanPayload } from './format/types'
import { activeLink, canLinkOpenedFile, type FileLink } from './storage'
import { COMMENT_MAX, cleanAuthor, commentsOf, noteComment, noteEdit, nodeIdsOf, type EditInfo, type EditSoort } from './collab'

export type { EditInfo }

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

/** Hoogstens zoveel stappen ongedaan te maken (zoals Gezinsplan). */
export const UNDO_LIMIT = 100
/** Wijzigingen in hetzelfde veld (dezelfde `key`) binnen dit venster zijn één undo-stap: typen is geen stap per toets. */
export const COALESCE_MS = 1500

const EDIT_SOORTEN: readonly EditSoort[] = ['bewerkt', 'faseToegevoegd', 'faseVerwijderd', 'contact', 'weergave']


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
  /**
   * Het fictieve voorbeeldplan van het startscherm. Waarom op het PlanDoc en niet los: ongedaan
   * maken brengt een PlanDoc terug, en de vlag moet mee terugkomen, anders zou de autosave een
   * teruggehaald voorbeeld bewaren (en het eigen plan vervangen). Alleen in het geheugen:
   * serializePlan krijgt enkel `plan` en `meta`.
   */
  example?: true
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
  canUndo: boolean
  canRedo: boolean
  /** De naam die de gebruiker in het paneel typte, of null. Alleen in het geheugen (ADR-0007). */
  author: string | null
  /** Het id van het document dat nu lokaal bewaard staat (na starten of een geslaagde bewaring). Voor de recente lijst. */
  storedId: string | null
}

export type OpenOutcome =
  | { kind: 'geopend'; doc: PlanDoc; templateHadPersonalData: boolean; templateHadUnknownFields: boolean; groot: boolean }
  | { kind: 'wachtwoordzin' }

/**
 * `bevestiging-nodig` zegt welke bevestigingen nog ontbreken, samen in één antwoord, zodat de UI ze
 * in één venster kan vragen (spec §5.4: "niet als twee vensters na elkaar"):
 * - `klareKopie`: het plan komt uit een versleuteld bestand (versleuteling.md §4.1);
 * - `download`: de modus `shared` zonder File System Access API (de waarschuwing over Downloads).
 */
export type SaveOutcome =
  | { kind: 'bewaard'; ref: DocumentRef; native: boolean }
  | { kind: 'bevestiging-nodig'; download: boolean; klareKopie: boolean }

/** Bevestigingen voor één bewaring. Geldt alleen voor die ene aanroep: de sessie onthoudt ze niet. */
export interface SaveConfirmations {
  /** De gebruiker koos "Toch downloaden" in de waarschuwing van de modus `shared` (spec §5.4). */
  downloadConfirmed?: boolean
}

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
   * Sinds #188 geeft de app in `shared` wel `true` mee, samen met `confirmDownloads`.
   */
  allowDownloads?: boolean
  /**
   * Vraagt elke download eerst een bevestiging (#188, spec §5.4, modus `shared`)? Standaard nee.
   * Waarom in de sessie en niet alleen in de UI: dit is de enige plek waarlangs een bestand naar
   * buiten gaat. Zo kan ook een latere knop of een actie in een melding geen download maken zonder
   * dat de gebruiker de waarschuwing zag (fail closed, vóór het versleutelen en vóór `files.save`).
   * Met de File System Access API kiest de gebruiker zelf het bestand: geen download, dus geen
   * waarschuwing (§5.4).
   */
  confirmDownloads?: boolean
}

export interface PlanSession {
  snapshot(): PlanSnapshot
  subscribe(listener: () => void): () => void
  /**
   * Kan "Bewaren als bestand" (ook versleuteld) hier gebeuren? Nee als downloads niet mogen en de
   * browser alleen de terugval met een download kent. De UI verbergt de knoppen dan.
   */
  canSaveToFile(): boolean
  /**
   * Vraagt een bewaring als bestand hier eerst de waarschuwing over Downloads (#188)? Ja in de modus
   * `shared` zonder File System Access API. Zo kan de UI de waarschuwing vóór de dialoog voor de
   * wachtwoordzin tonen. De sessie dwingt het daarna zelf ook af.
   */
  asksDownloadConfirm(): boolean
  /** Voor het diagnoserapport: heeft deze browser de File System Access API? Alleen ja of nee. */
  fileSystemAccess(): boolean
  /** Voor het diagnoserapport: schrijft "Bewaren als bestand" terug naar een gekoppeld bestand? Alleen ja of nee. */
  hasLinkedFile(): boolean
  /** Opent het plan dat lokaal bewaard is, of null als er geen is. */
  start(): Promise<PlanDoc | null>
  /** Staat er lokaal een plan (ook als het nu niet open is)? */
  hasStored(): Promise<boolean>
  /** Een nieuw plan met drie fasen (spec §2.2). Vervangt het lokaal bewaarde plan. */
  newPlan(): PlanDoc
  /**
   * Een plan uit een voorstel dat de begeleider bevestigde (#193, import uit Word). Een nieuw
   * document, lokaal bewaard zoals een nieuw plan; het Word-bestand zelf wordt nergens bewaard.
   */
  openImport(plan: SignaleringsplanPayload): PlanDoc
  /**
   * Een nieuw plan uit een sjabloon (spec §3.8 S2, #185): nieuwe id's, lege persoonsvelden, het
   * sjabloon zelf blijft ongewijzigd. Vervangt het lokaal bewaarde plan, zoals `newPlan`.
   */
  newPlanFromTemplate(template: Envelope): PlanDoc
  /**
   * Zet een gewijzigd plan uit de editor, als undo-stap met een geschiedenisregel, en bewaart het
   * lokaal. Zonder `change` geldt "Plan bewerkt". Hetzelfde plan (geen wijziging) doet niets.
   */
  update(plan: SignaleringsplanPayload, change?: EditInfo): void
  undo(): void
  redo(): void
  /** De naam van wie nu bewerkt: hoogstens 100 tekens, alleen in het geheugen. Leeg wordt null. */
  setAuthor(name: string): void
  /** Een opmerking bij een onderdeel van het plan (kop, fase, item of contactpersoon). Lege tekst of een onbekend onderdeel doet niets. */
  addComment(nodeId: string, text: string): void
  resolveComment(id: string, resolved: boolean): void
  /**
   * Wordt een grafsteen zonder tekst of naam (ADR-0001, collaboration.ts in core). Definitief: geen
   * undo-stap, en ook de snapshots van ongedaan maken krijgen de grafsteen.
   */
  deleteComment(id: string): void
  /** Opent het fictieve voorbeeld: nooit bewaard, nooit in de recente lijst. */
  openExample(plan: SignaleringsplanPayload): PlanDoc
  /**
   * Voor "Verder met je laatste plan": staat het document `key` nog lokaal, en met welke titel?
   * De titel is de voornaam, of '' zonder voornaam. Ze gaat alleen naar de zichtbare tekst van
   * het startscherm (startscherm.md §4.3), nooit naar de recente lijst of een log.
   */
  peek(key: string): Promise<PeekResult>
  openFile(): Promise<OpenOutcome>
  openWithPassphrase(zin: string): Promise<OpenOutcome & { kind: 'geopend' }>
  cancelPassphrase(): void
  /** Versleutelt het plan met een zin (PBKDF2, 600 000 iteraties) en geeft de bestandstekst. */
  encryptForFile(zin: string): Promise<string>
  /**
   * Schrijft een tekst uit encryptForFile weg als nieuw bestand. Binnen de klik (gebruikersgebaar).
   * Met `confirmDownloads` en zonder File System Access API eerst `downloadConfirmed`, anders
   * `bevestiging-nodig` en geen bestand.
   */
  writeEncryptedFile(text: string, opts?: SaveConfirmations): Promise<SaveOutcome>
  /**
   * Bewaren als bestand. Met `passphrase`: versleuteld. Zonder: klare tekst, maar bij een plan uit
   * een versleuteld bestand alleen met `plainConfirmed` (anders `bevestiging-nodig`). `asNew`: niet
   * terugschrijven naar het gekoppelde bestand (na een conflict, of als het bestand weg is).
   * Met `confirmDownloads` en zonder File System Access API ook `downloadConfirmed` (#188).
   */
  saveToFile(opts?: { passphrase?: string; plainConfirmed?: boolean; asNew?: boolean } & SaveConfirmations): Promise<SaveOutcome>
  /**
   * Licentie in `readonly` (#187, spec licentietoken §5.2, B-15): bewerken, ongedaan maken, opnieuw
   * doen, opmerkingen en een nieuw plan uit; openen en "Bewaren als bestand" aan. Een aparte vlag
   * naast `doc.readOnly` (een bestand uit een nieuwere versie), die ook bewaren als bestand uitzet.
   */
  setLicenseReadOnly(on: boolean): void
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

/**
 * Dezelfde snapshot, met de opmerking `tomb.id` vervangen door de grafsteen. Waarom de hele
 * opmerking en niet alleen `text`: ook `by` (een naam) en `nodeId` mogen niet terugkomen. Een
 * snapshot van vóór de opmerking (ze bestaat er nog niet) blijft ongewijzigd.
 */
function withTombstone(doc: PlanDoc, tomb: Comment): PlanDoc {
  const comments = commentsOf(doc.meta)
  if (!comments.some((c) => c.id === tomb.id && c !== tomb)) return doc
  const envelope = { ...doc.meta.envelope, comments: comments.map((c) => (c.id === tomb.id ? tomb : c)) } as PlanMeta['envelope']
  return { ...doc, meta: { ...doc.meta, envelope } }
}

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

  let state: PlanSnapshot = {
    doc: null,
    awaitingPassphrase: false,
    local: 'idle',
    localBlock: null,
    savedAt: null,
    canUndo: false,
    canRedo: false,
    author: null,
    storedId: null,
  }
  const listeners = new Set<() => void>()
  /** De tekst van een versleuteld bestand tot de zin er is. Nooit gelogd of getoond. */
  let pendingEncrypted: string | null = null
  /** Het bestand waarnaar "Bewaren als bestand" terugschrijft (alleen met de File System Access API). */
  let link: FileLink | null = null

  /** Ongedaan maken: alleen in het geheugen van deze sessie, nooit bewaard. */
  let past: PlanDoc[] = []
  let future: PlanDoc[] = []
  let lastKey: { key: string; at: number } | null = null
  /**
   * Licentie in `readonly` (#187). Waarom in de sessie en niet alleen in de UI: een editor die nog
   * een wijziging stuurt (tiptap, een sneltoets, een late onChange), moet hier geweigerd worden,
   * zoals in Gezinsplan (usePlanStore). Waarom niet op `doc.readOnly`: die vlag zet ook
   * "Bewaren als bestand" uit, en exporteren moet in elke licentiestate kunnen (B-15).
   */
  let licenseReadOnly = false

  /** Mag het plan nu gewijzigd worden? Niet zonder plan, niet bij een nieuwere versie, niet in licentie-readonly. */
  const editable = (doc: PlanDoc | null): doc is PlanDoc => doc !== null && !doc.readOnly && !licenseReadOnly

  const set = (patch: Partial<PlanSnapshot>) => {
    const next = { ...state, ...patch }
    const canEdit = editable(next.doc)
    state = { ...next, canUndo: canEdit && past.length > 0, canRedo: canEdit && future.length > 0 }
    for (const l of [...listeners]) l()
  }

  /** Een ander document (nieuw, geopend, voorbeeld, gesloten): de stapels horen bij het vorige en vallen weg. */
  const resetUndo = () => {
    past = []
    future = []
    lastKey = null
  }

  /** De meta met een nieuwe `updatedAt`. */
  const touched = (meta: PlanMeta, at: Date): PlanMeta => ({ ...meta, envelope: { ...meta.envelope, updatedAt: at.toISOString() } })

  /**
   * Eén undo-stap: het huidige document gaat op de stapel (behalve bij typen in hetzelfde veld
   * binnen COALESCE_MS), opnieuw doen vervalt, en het nieuwe document wordt lokaal bewaard.
   */
  function commit(next: PlanDoc, key?: string) {
    const doc = state.doc
    if (!doc) return
    const t = now().getTime()
    const coalesce = key !== undefined && lastKey !== null && lastKey.key === key && t - lastKey.at < COALESCE_MS
    lastKey = key !== undefined ? { key, at: t } : null
    if (!coalesce) past = [...past, doc].slice(-UNDO_LIMIT)
    future = []
    set({ doc: next })
    persist(next)
  }

  /** Opmerkingen en geschiedenis aanpassen, als één undo-stap (zoals Gezinsplan). Niet in alleen-lezen. */
  function changeCollaboration(recipe: (doc: PlanDoc, at: Date) => PlanMeta | null) {
    const doc = state.doc
    if (!editable(doc)) return
    const at = now()
    const meta = recipe(doc, at)
    if (meta === null) return
    // De spread houdt `encryptedOrigin` en `example` vast: een opmerking maakt van een plan uit
    // een versleuteld bestand geen gewoon plan (spec §5.4 punt 17), en van een voorbeeld geen bewaard plan.
    commit({ ...doc, meta: touched(meta, at) })
  }

  /** Een bestaande, niet-verwijderde opmerking met dit id. */
  const visible = (doc: PlanDoc, id: unknown) => typeof id === 'string' && commentsOf(doc.meta).some((c) => c.id === id && !c.deleted)

  /**
   * Lokaal bewaren via de wachtrij van createDocumentPersistence: één bewerking tegelijk, de
   * nieuwste wint, en een conflict met een ander tabblad stopt alles (ADR-0006).
   * Een alleen-lezen plan wordt nooit bewaard. Na een onleesbaar bewaard plan ook niet: dan zou het
   * nieuwe plan het oude record (dat we niet konden lezen) vervangen of een conflict geven.
   */
  function persist(doc: PlanDoc) {
    // Het voorbeeld wordt nooit bewaard: het zou het eigen plan van de gebruiker vervangen (#178).
    if (doc.example || doc.readOnly || state.localBlock === 'onleesbaar' || state.localBlock === 'conflict') return
    set({ local: 'bezig' })
    persistence.schedule(async () => {
      try {
        const text = serializePlan(doc.plan, doc.meta)
        const id = docId(doc)
        const ref = await persistence.save(text, { id, origin: doc.encryptedOrigin ? id : undefined })
        set({ local: 'bewaard', localBlock: null, savedAt: ref.updatedAt ? new Date(ref.updatedAt) : now(), storedId: id })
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
    resetUndo()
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

  /**
   * Moet deze bewaring eerst de waarschuwing over Downloads tonen? Waarom `native !== true` en niet
   * `=== false`: een connector die niets zegt, telt als een download (fail closed).
   */
  const downloadNeedsConfirm = (opts: SaveConfirmations) =>
    deps.confirmDownloads === true && files.capabilities().native !== true && opts.downloadConfirmed !== true

  async function writeFile(text: string, encrypted: boolean, asNew = false): Promise<SaveOutcome & { kind: 'bewaard' }> {
    // Vangnet onder de UI, die de knoppen al verbergt: één plek waarlangs elk bestand naar buiten
    // gaat, zodat ook een latere knop of een melding met 'Bewaar als nieuw bestand' in `shared`
    // geen download kan maken. Fail-closed, vóór er iets naar de connector gaat.
    if (!canSaveToFile()) throw new NotSupportedError()
    const doc = state.doc
    // Het voorbeeld gaat nooit naar een bestand (open vraag 4 aan de PO); de UI verbergt de knoppen al.
    if (doc?.example) throw new NotSupportedError()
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
    asksDownloadConfirm: () => downloadNeedsConfirm({}),
    fileSystemAccess: () => files.capabilities().native === true,
    hasLinkedFile: () => state.doc !== null && activeLink(link, docId(state.doc), files) !== null,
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
        // kopie in de back-ups komt met een vervolgissue (buiten #178, B-32).
        log('starten', safeErrorCode(error))
        set({ localBlock: 'onleesbaar' })
        throw error
      }
      // Fail-closed: een leesfout van de vlag geeft het id terug, dus "uit een versleuteld bestand".
      const origin = await persistence.readOrigin(id)
      persistence.adopt(stored.ref, origin)
      const doc: PlanDoc = { plan: opened.plan, meta: opened.meta, readOnly: opened.readOnly, encryptedOrigin: origin === id }
      link = null
      resetUndo()
      set({ doc, local: 'bewaard', savedAt: stored.ref.updatedAt ? new Date(stored.ref.updatedAt) : null, storedId: id })
      return doc
    },

    async hasStored() {
      return typeof (await store.getMeta(CURRENT_KEY)) === 'string'
    },

    newPlan() {
      // Een nieuw plan vervangt het bewaarde plan: dat is bewerken (spec §5.2). De UI zet de knop
      // al uit; dit is het vangnet, fail-closed vóór er iets verandert.
      if (licenseReadOnly) throw new NotSupportedError()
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
      resetUndo()
      set({ doc, awaitingPassphrase: false })
      persist(doc)
      return doc
    },

    openImport(plan) {
      const doc: PlanDoc = { plan, meta: freshMeta(newId(), now().toISOString()), readOnly: false, encryptedOrigin: false }
      pendingEncrypted = null
      link = null
      resetUndo()
      set({ doc, awaitingPassphrase: false })
      persist(doc)
      return doc
    },

    newPlanFromTemplate(template) {
      if (licenseReadOnly) throw new NotSupportedError()
      const made = planFromTemplate(template, now().toISOString(), newId)
      const doc: PlanDoc = { plan: made.plan, meta: { envelope: made.envelope, readOnly: false }, readOnly: false, encryptedOrigin: false }
      pendingEncrypted = null
      link = null
      resetUndo()
      set({ doc, awaitingPassphrase: false })
      persist(doc)
      return doc
    },

    update(plan, change) {
      const doc = state.doc
      if (!editable(doc) || plan === doc.plan) return
      // Een onbekende soort (een cast of een JS-aanroeper) wordt "Plan bewerkt": nooit vrije tekst
      // in de geschiedenis, en een bewerking verdwijnt nooit stil uit de geschiedenis.
      const soort: EditSoort = change && EDIT_SOORTEN.includes(change.soort) ? change.soort : 'bewerkt'
      const at = now()
      const meta = noteEdit(doc.meta, state.author, at, soort)
      // Een wissel van weergave is altijd een eigen stap (spec §5.1), dus zonder `key`.
      commit({ ...doc, plan, meta: touched(meta, at) }, soort === 'weergave' ? undefined : change?.key)
    },

    undo() {
      const doc = state.doc
      if (!editable(doc) || past.length === 0) return
      const prev = past[past.length - 1]!
      past = past.slice(0, -1)
      future = [doc, ...future]
      lastKey = null
      set({ doc: prev })
      persist(prev)
    },

    redo() {
      const doc = state.doc
      if (!editable(doc) || future.length === 0) return
      const next = future[0]!
      future = future.slice(1)
      past = [...past, doc].slice(-UNDO_LIMIT)
      lastKey = null
      set({ doc: next })
      persist(next)
    },

    setAuthor(name) {
      set({ author: cleanAuthor(name) })
    },

    addComment(nodeId, text) {
      changeCollaboration((doc, at) => {
        if (typeof text !== 'string' || typeof nodeId !== 'string' || !nodeIdsOf(doc.plan).has(nodeId)) return null
        const clean = text.trim()
        if (!clean) return null
        // Het paneel laat niet meer toe; hier nog eens, want de sessie vertrouwt geen oproeper.
        const capped = codePoints(clean) > COMMENT_MAX ? Array.from(clean).slice(0, COMMENT_MAX).join('') : clean
        const by = state.author
        const comment = newComment({ nodeId, by, at: at.toISOString(), text: capped }, newId)
        return noteComment(doc.meta, by, at, 'opmerkingGeplaatst', [...commentsOf(doc.meta), comment])
      })
    },

    resolveComment(id, resolved) {
      changeCollaboration((doc, at) => {
        if (!visible(doc, id) || typeof resolved !== 'boolean') return null
        if (commentsOf(doc.meta).some((c) => c.id === id && c.resolved === resolved)) return null
        const comments = setCommentResolved(commentsOf(doc.meta), id, resolved, at.toISOString())
        return noteComment(doc.meta, state.author, at, resolved ? 'opmerkingOpgelost' : 'opmerkingHeropend', comments)
      })
    },

    deleteComment(id) {
      const doc = state.doc
      if (!editable(doc) || !visible(doc, id)) return
      const at = now()
      const meta = noteComment(doc.meta, state.author, at, 'opmerkingVerwijderd', removeComment(commentsOf(doc.meta), id, at.toISOString()))
      const tomb = commentsOf(meta).find((c) => c.id === id)
      if (!tomb) return
      // Verwijderen is definitief (ADR-0001, spec §5.1): wie een opmerking verwijdert, doet dat vaak
      // net omdat er een naam of iets gevoeligs in staat. Daarom (1) is het geen undo-stap, en (2)
      // krijgt elke snapshot op de stapels dezelfde grafsteen. Anders zou Ctrl+Z voor een andere
      // bewerking de tekst en de naam terugbrengen, en via persist() opnieuw lokaal bewaren en bij
      // de volgende export in een bestand zetten. Opnieuw doen vervalt, zoals na elke nieuwe wijziging.
      past = past.map((d) => withTombstone(d, tomb))
      future = []
      lastKey = null
      // De spread houdt `encryptedOrigin` en `example` vast, zoals changeCollaboration.
      const next: PlanDoc = { ...doc, meta: touched(meta, at) }
      set({ doc: next })
      persist(next)
    },

    openExample(plan) {
      const doc: PlanDoc = { plan, meta: freshMeta(newId(), now().toISOString()), readOnly: false, encryptedOrigin: false, example: true }
      pendingEncrypted = null
      link = null
      resetUndo()
      set({ doc, awaitingPassphrase: false })
      return doc
    },

    async peek(key) {
      try {
        if ((await store.getMeta(CURRENT_KEY)) !== key) return 'niet-gevonden'
        const stored = await persistence.openStored(key)
        return { title: openText(stored.text).plan.kop.voornaam }
      } catch (error) {
        if (error instanceof NotFoundError) return 'niet-gevonden'
        // Alleen een vaste bewerking en een code (ADR-0001). `mislukt`: geen "Verder", geen titel.
        log('starten', safeErrorCode(error))
        return 'mislukt'
      }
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

    async writeEncryptedFile(text, opts = {}) {
      if (!canSaveToFile()) throw new NotSupportedError()
      // Een versleuteld bestand is geen klare kopie, maar wel een bestand in Downloads (§5.4).
      if (downloadNeedsConfirm(opts)) return { kind: 'bevestiging-nodig', download: true, klareKopie: false }
      return writeFile(text, true)
    },

    async saveToFile(opts = {}) {
      // Geen await vóór writeFile (behalve bij het versleutelen, zoals voorheen): een async functie
      // loopt synchroon tot de eerste await, dus files.save gebeurt nog binnen de klik. De terugval
      // met <a download> vraagt dat gebruikersgebaar, ook na het bevestigingsvenster (#188).
      // Al vóór het versleutelen: anders draait PBKDF2 voor een bestand dat er nooit komt.
      if (!canSaveToFile()) throw new NotSupportedError()
      const download = downloadNeedsConfirm(opts)
      if (opts.passphrase !== undefined) {
        if (download) return { kind: 'bevestiging-nodig', download: true, klareKopie: false }
        return writeFile(await session.encryptForFile(opts.passphrase), true)
      }
      const doc = state.doc
      // Geen stille klare kopie (versleuteling.md §4.1): eerst een bevestiging. Komt er ook een
      // download bij, dan beide in één antwoord, zodat de UI één venster toont (§5.4).
      const klareKopie = doc?.encryptedOrigin === true && !opts.plainConfirmed
      if (klareKopie || download) return { kind: 'bevestiging-nodig', download, klareKopie }
      return writeFile(currentText(), false, opts.asNew)
    },

    setLicenseReadOnly(on) {
      if (licenseReadOnly === on) return
      licenseReadOnly = on
      // Typen in hetzelfde veld na een wissel is een nieuwe stap.
      lastKey = null
      set({})
    },

    async close() {
      await persistence.flush()
      pendingEncrypted = null
      link = null
      resetUndo()
      // storedId terug op null: bij het heropenen van hetzelfde plan verandert het dan opnieuw, zodat
      // App het weer in de recente lijst zet (ook na "Lijst wissen") en `at` ververst.
      set({ doc: null, awaitingPassphrase: false, storedId: null })
    },

    flush: () => persistence.flush(),
  }
  return session
}

export interface UsePlanOptions {
  /** Licentie in `readonly` (#187): zie PlanSession.setLicenseReadOnly. */
  licenseReadOnly?: boolean
}

/** De toestand van de sessie voor React. */
export function usePlan(session: PlanSession, { licenseReadOnly = false }: UsePlanOptions = {}): PlanSnapshot {
  // Waarom useLayoutEffect: vóór de browser tekent en vóór elke gebruikersinvoer, zodat een editor
  // die nog bewerkbaar getekend werd, geen wijziging meer kan doorgeven (zoals usePlanStore in Gezinsplan).
  useLayoutEffect(() => {
    session.setLicenseReadOnly(licenseReadOnly)
  }, [session, licenseReadOnly])
  return useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot)
}
