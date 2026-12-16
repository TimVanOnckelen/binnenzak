import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RECENT_DATABASE, SETTING_KEYS, appendHistory, isFormatError, keyDatabaseName, newComment, randomId, removeComment, setCommentResolved, visibleComments, type FormatErrorCode } from '@binnenzak/core'
import { t } from './i18n'
import { LICENSE_TOKEN_KEY } from '@binnenzak/license'
import { ConflictError, NotFoundError, databaseName, type DocumentRef, type LocalStore } from '@binnenzak/connectors'
import { getKeyring } from './keyring'
import type { FamilyPlan } from './types'
import { emptyPlan, normalizePlan } from './model'
import { clearAllPositionsIn, clearPositionIn, setPositionIn } from './positions'
import { isViewKey, type ViewKey } from './views/registry'
import { planBytes } from './planSize'
import { BACKUP_SINCE_KEY } from './backupReminder'
import {
  APP_ID,
  commentsOf,
  historyOf,
  mergeDocumentMeta,
  newDocumentMeta,
  openText,
  serializePlan,
  withCollaboration,
  type DocumentMeta,
  type OpenedPlan,
} from './format/gezinsplan'
import {
  CURRENT_KEY,
  DOCUMENT_KEY,
  LEGACY_KEY,
  RECORD_NAME,
  errorName,
  startFromStores,
  type Recovered,
  type StartState,
  type StorageLike,
} from './format/storageMigration'
import { logError } from './diagnose'

const HISTORY_LIMIT = 100
// Consecutive updates with the same key within this window form one undo step
// (e.g. typing in one field), instead of one step per keystroke.
const COALESCE_MS = 1500
const AUTOSAVE_MS = 600
// Bewerkingen binnen dit venster, door dezelfde auteur, zijn één regel in de geschiedenis (#24).
const EDIT_ENTRY_MS = 30 * 60 * 1000

/**
 * Noteert dat `by` het plan bewerkte. Alleen een vaste omschrijving, nooit inhoud (ADR-0001):
 * een regel per bewerkingsronde, geen regel per toetsaanslag.
 */
function noteEdit(meta: DocumentMeta, by: string | null, now: Date): DocumentMeta {
  const history = historyOf(meta)
  const summary = t('geschiedenis.bewerkt')
  const last = history[history.length - 1]
  const at = now.toISOString()
  if (last && last.by === by && last.summary === summary && now.getTime() - Date.parse(last.at) < EDIT_ENTRY_MS) {
    return withCollaboration(meta, [...history.slice(0, -1), { ...last, at }], commentsOf(meta))
  }
  return withCollaboration(meta, appendHistory(history, { by, at, summary }), commentsOf(meta))
}

/** A plan plus what the file format keeps around it (envelope fields, unknown fields). */
interface Doc {
  plan: FamilyPlan
  meta: DocumentMeta
  /**
   * Het document kwam uit een versleuteld bestand (#12, versleuteling.md §4.1). Waarom op het
   * Doc en niet los: ongedaan maken en opnieuw doen brengen zo ook de juiste herkomst terug.
   */
  fromEncryptedFile?: boolean
  /**
   * Het niet-opgeslagen voorbeeldplan (#104, B-18). Waarom op het Doc en niet als losse waarde:
   * ongedaan maken en opnieuw doen brengen een Doc uit de geschiedenis terug, en de markering moet
   * mee terugkomen. Anders zou de autosave een teruggehaald voorbeeld in IndexedDB bewaren (en het
   * eigen plan vervangen) zonder melding. Alleen in het geheugen: serializePlan krijgt enkel `plan`
   * en `meta`, dus een bewaard bestand heeft nooit een markering.
   */
  example?: true
}

/** Read-only view of a file from a newer version (spec §4). Never in the undo history, never saved. */
interface ReadOnlyDoc {
  plan: FamilyPlan
  /**
   * Het alleen-lezen plan kwam uit een versleuteld bestand (#12, versleuteling.md §4.1). Waarom
   * op het ReadOnlyDoc en niet in de app: PNG, SVG en afdrukken tonen dit plan, en elke weg
   * waarlangs het opent (bestand, herladen, "Verder met je laatste plan") moet de herkomst
   * meegeven. Met de herkomst aan het plan gekoppeld kan ze ook nooit blijven hangen op een
   * ander plan: sluiten, wissen of een ander plan openen vervangt het hele ReadOnlyDoc.
   */
  fromEncryptedFile: boolean
}

const freshDoc = (plan: FamilyPlan = emptyPlan()): Doc => ({ plan, meta: newDocumentMeta() })

/**
 * Autosave: never sanitizes (the state is already clean, see SerializeOptions), but if the state
 * somehow is not a valid file, the sanitizing writer repairs it instead of failing the save.
 */
function serializeForStorage(doc: Doc): string {
  try {
    return serializePlan(doc.plan, doc.meta, { sanitize: false })
  } catch (error) {
    if (!isFormatError(error)) throw error
    return serializePlan(doc.plan, doc.meta)
  }
}

interface History {
  past: Doc[]
  present: Doc
  future: Doc[]
}

/**
 * Every key this app still writes to localStorage: only settings, one timestamp for the backup
 * reminder (#17) and the license token (#19, only with an organisation sign-in, never in the
 * mode `shared`), never content (#11). Listed in the cookie statement. Wiping removes them all.
 */
export const LOCAL_STORAGE_KEYS = ['gezinsplan_page_size', 'gezinsplan_page_orientation', BACKUP_SINCE_KEY, LICENSE_TOKEN_KEY]
/**
 * IndexedDB databases of this app: the plan itself, (#12) the device key that encrypts it, and
 * (#104, spec startscherm §5.3) the list of recent plans. Waarom alle drie hier: browsers zonder
 * `indexedDB.databases()` wissen enkel wat we kennen. Listed in the cookie statement, and wiped in
 * the shared-device mode.
 */
export const IDB_DATABASES = [databaseName(APP_ID), keyDatabaseName(APP_ID), RECENT_DATABASE]

/**
 * The default store: encrypted IndexedDB (#12, keyring.ts). Created on first use, not at import:
 * tests inject their own.
 * Waarom versleuteld (ADR-0004 laag 1, B-04): een losse kopie van de gegevens zonder de sleutel
 * mag het plan niet leesbaar bevatten. Een volledige kopie van het profiel bevat zonder passkey
 * ook de sleutel (spec versleuteling.md §1.2 punt 3). De gebruiker merkt er niets van. Niet in de
 * modus `shared` (#13): daar is er geen IndexedDB, alleen geheugen (deviceMode.storesFor).
 */
const getDefaultStore = (): LocalStore => getKeyring().store

/**
 * Meta-sleutel: het id van het document dat uit een versleuteld bestand kwam (#12, §4.1).
 * Waarom bewaard en niet alleen in het geheugen: na herladen, in een nieuw tabblad of na een
 * herstart staat het plan nog in de opslag. Zonder deze vlag zou "Bewaren als bestand" het dan
 * zonder waarschuwing als klare tekst wegschrijven. De waarde is alleen het document-id, dat al
 * zichtbare metadata is (meta `current`, §1.2 punt 7): geen inhoud.
 * Waarom het id en geen boolean: zo hoort de vlag aantoonbaar bij één document en kan ze nooit
 * op een ander plan blijven hangen.
 */
export const ENCRYPTED_ORIGIN_KEY = 'encryptedOrigin'

/**
 * Opslag die niets bewaart. Ook voor de modus `shared` (#13): geen migratie uit localStorage en
 * geen pagina-instellingen op het toestel.
 */
export const NO_STORAGE: StorageLike = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
/** localStorage can itself throw (blocked cookies in some browsers); then there is nothing to migrate. */
export function getLocalStorage(): StorageLike {
  try {
    return window.localStorage
  } catch {
    return NO_STORAGE
  }
}

/** Size of a doc as it would be stored, for the size warning right after loading. */
function measure(doc: Doc): number {
  try {
    return planBytes(serializeForStorage(doc))
  } catch {
    return 0
  }
}

export type StoreStatus = 'loading' | 'ready'

export interface PlanStoreOptions {
  /**
   * Licentie in `readonly` (#19, B-15): bewerken, ongedaan maken en opmerkingen uit; openen,
   * bewaren als bestand en exporteren blijven. Los van `readOnly` (een bestand uit een nieuwere
   * versie), want die twee mogen verschillende dingen: zie spec licentietoken §5.2.
   */
  licenseReadOnly?: boolean
}

export function usePlanStore(
  store: LocalStore = getDefaultStore(),
  storage: StorageLike = getLocalStorage(),
  { licenseReadOnly = false }: PlanStoreOptions = {},
) {
  // Waarom eerst 'loading': de start is asynchroon. Een bewerkbare editor vóór het laden zou een
  // leeg plan laten bewaren dat het bewaarde plan overschrijft. Tot 'ready' weigert de store elke
  // wijziging en staat de autosave uit.
  const [status, setStatus] = useState<StoreStatus>('loading')
  const statusRef = useRef<StoreStatus>('loading')
  const [history, setHistory] = useState<History>(() => ({ past: [], present: freshDoc(), future: [] }))
  const [readOnly, setReadOnly] = useState<ReadOnlyDoc | null>(null)
  // Blocking lasts the whole session (until a wipe): the protected document is still in storage.
  const [blocked, setBlocked] = useState<FormatErrorCode | null>(null)
  // Another tab saved this plan: autosave stops for this session, the user reloads (no auto-merge, ADR-0006).
  const [conflict, setConflict] = useState(false)
  // IndexedDB cannot be used at all (private mode, …): autosave is impossible this session.
  const [unavailable, setUnavailable] = useState<string | null>(null)
  // Kan er nog inhoud op dit toestel staan terwijl IndexedDB niet werkt? Dan noemt de melding de
  // wis-optie. Standaard true: bij twijfel nooit "er blijft niets achter" beloven (ADR-0007).
  const [deviceContent, setDeviceContent] = useState(true)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [bytes, setBytes] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [removedImages, setRemovedImages] = useState(0)
  const [recovered, setRecovered] = useState<Recovered[]>([])
  // B-32: een oudere back-up viel weg omdat er hoogstens 3 per toestel blijven. Alleen een vlag:
  // de melding bevat nooit inhoud of namen.
  const [backupTrimmed, setBackupTrimmed] = useState(false)
  const lastKey = useRef<{ key: string; at: number } | null>(null)
  // Was er bij de start een bewaard plan? Null tot de start klaar is. Het startscherm (#104) toont
  // zich alleen als er geen is.
  const [startedEmpty, setStartedEmpty] = useState<boolean | null>(null)
  // Id van het document dat nu in IndexedDB staat (na laden of een geslaagde autosave), voor de
  // recente verwijzingen (#104). Null zolang er niets bewaard is.
  const [storedId, setStoredId] = useState<string | null>(null)
  // Naam van wie nu bewerkt. Het veld zelf onthouden we niet tussen sessies (op een gedeeld
  // toestel zou de volgende gebruiker anders met de naam van de vorige werken, ADR-0007). Let op:
  // de naam komt wel als `by` in history[] en comments[] van het document, en dat document
  // bewaart de autosave in IndexedDB (behalve in de modus `shared`). De UI zegt dat ook zo.
  // Zodra aanmelden bestaat, komt ze uit het M365- of Google-account (architectuur §6.4).
  const [author, setAuthorState] = useState<string | null>(null)
  const authorRef = useRef<string | null>(null)
  const setAuthor = useCallback((name: string) => {
    const clean = name.trim().slice(0, 100)
    authorRef.current = clean || null
    setAuthorState(authorRef.current)
  }, [])

  /** The stored record of the current document (with the etag of the last open or save). */
  const currentRef = useRef<DocumentRef | null>(null)
  /** The Doc that is in storage now: no autosave until the present differs (opvolgpunt #10). */
  const persisted = useRef<Doc | null>(null)
  /** One storage operation at a time: a second save waits and uses the new etag. */
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pending = useRef<Doc | null>(null)
  const stopped = useRef(false)
  /** What the meta ENCRYPTED_ORIGIN_KEY holds now, so a save only rewrites it when it changes. */
  const persistedOrigin = useRef<string | undefined>(undefined)

  // Mirrors `readOnly` synchronously, so a change sent right after opening is already refused.
  const readOnlyRef = useRef<ReadOnlyDoc | null>(null)
  const setReadOnlyBoth = useCallback((next: ReadOnlyDoc | null) => {
    readOnlyRef.current = next
    setReadOnly(next)
  }, [])

  // Synchroon gespiegeld, zodat een wijziging die een editor nog stuurt, meteen geweigerd wordt.
  // Waarom useLayoutEffect: vóór de browser tekent en vóór elke gebruikersinvoer.
  const licenseReadOnlyRef = useRef(licenseReadOnly)
  useLayoutEffect(() => {
    licenseReadOnlyRef.current = licenseReadOnly
  }, [licenseReadOnly])
  /** Bewerken mag niet: tijdens laden, bij een nieuwer bestand, of bij een licentie in alleen-lezen. */
  const editBlocked = useCallback(
    () => readOnlyRef.current !== null || licenseReadOnlyRef.current || statusRef.current !== 'ready',
    [],
  )

  /**
   * Leest de herkomstvlag (#12 §4.1) voor het plan met id `planId`.
   * Waarom fail-closed (bij een leesfout geldt het plan als versleuteld): niet weten of het plan
   * uit een versleuteld bestand kwam, mag nooit een stille klare kopie geven. In het slechtste
   * geval vraagt de app eens te veel om bevestiging; de gebruiker kan dan nog bewust een klare
   * kopie maken. Alleen de foutnaam gaat naar de log, nooit de melding (ADR-0001).
   */
  const readOriginFor = useCallback(async (planId: string): Promise<string | undefined> => {
    try {
      const v = await store.getMeta(ENCRYPTED_ORIGIN_KEY)
      return typeof v === 'string' ? v : undefined
    } catch (error) {
      logError('Herkomst lezen mislukt', error)
      return planId
    }
  }, [store])

  // Asynchronous start: migrate from localStorage once, then open the current document.
  useEffect(() => {
    let cancelled = false
    const stopTrimListener = store.onBackupsTrimmed(() => {
      if (!cancelled) setBackupTrimmed(true)
    })
    const apply = (state: StartState, origin?: string) => {
      if (cancelled) return
      let doc = freshDoc()
      currentRef.current = null
      persistedOrigin.current = origin
      switch (state.kind) {
        case 'loaded':
          doc = { plan: state.opened.plan, meta: state.opened.meta, fromEncryptedFile: origin === state.opened.plan.id }
          currentRef.current = state.ref
          setStoredId(state.ref.id)
          setRemovedImages(state.opened.removedImages)
          setSavedAt(state.ref.updatedAt ? new Date(state.ref.updatedAt) : null)
          break
        case 'blocked':
          currentRef.current = state.ref ?? null
          setBlocked(state.code)
          // Ook een alleen-lezen plan (nieuwer schema) kan uit een versleuteld bestand komen: na
          // herladen mogen PNG, SVG en afdrukken het dan niet stil als klare tekst wegschrijven.
          if (state.opened) setReadOnlyBoth({ plan: state.opened.plan, fromEncryptedFile: origin === state.opened.plan.id })
          break
        case 'unavailable':
          if (state.opened) {
            doc = { plan: state.opened.plan, meta: state.opened.meta }
            setRemovedImages(state.opened.removedImages)
          }
          setUnavailable(state.name)
          setDeviceContent(state.deviceContent)
          setSaveError(state.name)
          break
        case 'empty':
          break
      }
      setRecovered(state.recovered)
      setBytes(state.kind === 'empty' ? 0 : measure(doc))
      persisted.current = doc
      setStartedEmpty(state.kind === 'empty')
      setHistory({ past: [], present: doc, future: [] })
      statusRef.current = 'ready'
      setStatus('ready')
    }
    // De herkomstvlag wordt gelezen vóór 'ready', zodat "Bewaren als bestand" ze nooit mist.
    // Ook bij 'blocked' met een getoond (alleen-lezen) plan: zie #12 §4.1 en de review van PR #77.
    const readOrigin = async (state: StartState): Promise<string | undefined> => {
      if (state.kind !== 'loaded' && !(state.kind === 'blocked' && state.opened)) return undefined
      return readOriginFor(state.opened!.plan.id)
    }
    startFromStores(storage, store, {
      serialize: (o: OpenedPlan) => serializeForStorage({ plan: o.plan, meta: o.meta }),
    }).then(async (state) => apply(state, await readOrigin(state)), (error: unknown) => {
      // startFromStores vangt zelf alles op; dit is een vangnet tegen een eeuwige laadtoestand.
      logError('Starten mislukt', error)
      // We weten niet wat er op het toestel staat: dus de melding mét wis-verwijzing (ADR-0007).
      apply({ kind: 'unavailable', name: errorName(error), recovered: [], deviceContent: true })
    })
    return () => {
      cancelled = true
      stopTrimListener()
    }
  }, [store, storage, setReadOnlyBoth, readOriginFor])

  /**
   * Applies `recipe` to a deep copy of the plan. Never mutates the current state. No-op while read-only or loading.
   * `recipe` returns whether it changed something; `false` means no undo step, no history line and
   * no autosave (spec mindmap-bewerken.md §6.2). Waarom de controle in de updater en niet vooraf
   * in de actie: de recipe ziet zo de echte huidige toestand, ook na een vorige actie in dezelfde
   * render. Waarom een aparte functie naast `update`: een bestaande recipe als
   * `(d) => (d.startNewRow = false)` geeft per ongeluk `false` terug en mag nooit stil wegvallen.
   *
   * `opts.authored === false`: de wijziging wordt bewaard en is een undo-stap, maar is geen
   * bewerking van de inhoud, dus geen geschiedenisregel (zie `setView`). Waarom een uitzondering
   * die je expliciet moet vragen en geen standaard: elke inhoudswijziging moet in de geschiedenis
   * komen, een vergeten vlag mag nooit stil auteurschap of een regel wegnemen.
   */
  const change = useCallback((recipe: (draft: FamilyPlan) => boolean, key?: string, opts?: { authored?: false }) => {
    // Read-only means read-only: also when an editor would still send a change (spec §4, #19).
    if (editBlocked()) return
    setHistory((h) => {
      const draft = structuredClone(h.present.plan)
      if (!recipe(draft)) return h
      draft.updatedAt = new Date()
      const now = Date.now()
      const coalesce = key && lastKey.current?.key === key && now - lastKey.current.at < COALESCE_MS
      lastKey.current = key ? { key, at: now } : null
      return {
        past: coalesce ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT),
        // Een aangepast voorbeeld blijft een voorbeeld: het wordt nooit bewaard (#104). En
        // fromEncryptedFile blijft staan: een plan uit een versleuteld bestand wordt door bewerken
        // geen gewoon plan (#12 §4.1, geen stille klare kopie). Daarom de spread van h.present.
        present: {
          ...h.present,
          plan: draft,
          meta: opts?.authored === false ? h.present.meta : noteEdit(h.present.meta, authorRef.current, draft.updatedAt),
        },
        future: [],
      }
    })
  }, [editBlocked])

  /** Applies `recipe` to a deep copy of the plan, as one undo step (see `change`). */
  const update = useCallback(
    (recipe: (draft: FamilyPlan) => void, key?: string) =>
      change((draft) => {
        recipe(draft)
        return true
      }, key),
    [change],
  )

  /*
   * Posities van de kaarten (#130, spec mindmap-bewerken.md §6.3). Allemaal via `change`, de kern
   * van `update`, dus met
   * editBlocked (alleen-lezen, licentie, laden), de undo-geschiedenis, noteEdit en de bestaande
   * autosave. Geen enkele actie schrijft zelf naar opslag: in de modus `shared` bewaart de
   * autosave alleen in het geheugen (#13, ADR-0007). Een actie die niets verandert, maakt geen stap.
   */

  /**
   * Zet de positie van kaart `id`. `coalesce` (toetsenbord, verplaatsknoppen): herhalingen op
   * dezelfde kaart binnen COALESCE_MS zijn één undo-stap. Slepen gebruikt het niet: één
   * sleepbeweging is al één aanroep bij het loslaten.
   */
  const setPosition = useCallback(
    (id: string, x: number, y: number, opts?: { coalesce?: boolean }) =>
      change((draft) => setPositionIn(draft, id, x, y), opts?.coalesce ? `positie-${id}` : undefined),
    [change],
  )

  /** Wist de positie van één kaart: ze gaat terug naar haar automatische plek. */
  const clearPosition = useCallback((id: string) => change((draft) => clearPositionIn(draft, id)), [change])

  /** "Automatisch schikken": wist alle posities, als één undo-stap. */
  const clearAllPositions = useCallback(() => change((draft) => clearAllPositionsIn(draft)), [change])

  /**
   * Kiest de weergave van het plan (#158, B-56, spec weergaven.md §10). Waarom via `change` en
   * niet als eigen state: de keuze hoort bij het plan, dus ze volgt hetzelfde pad als elke
   * wijziging (editBlocked, één undo-stap, `updatedAt`, autosave). Zo komt ze nooit in een eigen
   * sleutel op het toestel, en in de modus `shared` blijft ze in het geheugen (ADR-0007).
   * Waarom zonder noteEdit (`authored: false`): kijken is geen bewerken. Een regel "Plan bewerkt"
   * zou wie alleen van weergave wisselde als auteur in de dossier-PDF zetten (B-57,
   * pdf-export.md §1), met een naam die daar niet hoort. Geen `key`: elke wissel is een eigen
   * undo-stap en breekt een lopende samenvoeging van een andere actie af.
   * Dezelfde waarde of een waarde buiten de allowlist maakt geen stap.
   */
  const setView = useCallback(
    (key: ViewKey) =>
      change(
        (draft) => {
          if (!isViewKey(key) || draft.view === key) return false
          draft.view = key
          return true
        },
        undefined,
        { authored: false },
      ),
    [change],
  )

  /** Past opmerkingen en geschiedenis aan, als één (ongedaan te maken) stap. Niet tijdens laden of alleen-lezen. */
  const changeCollaboration = useCallback((recipe: (meta: DocumentMeta, now: Date) => DocumentMeta) => {
    if (editBlocked()) return
    lastKey.current = null
    setHistory((h) => {
      const now = new Date()
      return {
        past: [...h.past, h.present].slice(-HISTORY_LIMIT),
        // De spread houdt `example` (#104) en `fromEncryptedFile` (#12 §4.1) vast: een opmerking
        // plaatsen maakt van een voorbeeld geen bewaard plan, en van een plan uit een versleuteld
        // bestand geen gewoon plan (geen stille klare kopie).
        present: { ...h.present, plan: { ...h.present.plan, updatedAt: now }, meta: recipe(h.present.meta, now) },
        future: [],
      }
    })
  }, [editBlocked])

  /** Een opmerking bij één onderdeel van het plan. Lege tekst wordt genegeerd. */
  const addComment = useCallback((nodeId: string, text: string) => {
    const clean = text.trim()
    if (!clean) return
    changeCollaboration((meta, now) => {
      const by = authorRef.current
      const at = now.toISOString()
      const comment = newComment({ nodeId, by, at, text: clean }, randomId)
      return withCollaboration(
        meta,
        appendHistory(historyOf(meta), { by, at, summary: t('geschiedenis.opmerkingGeplaatst') }),
        [...commentsOf(meta), comment],
      )
    })
  }, [changeCollaboration])

  const resolveComment = useCallback((id: string, resolved: boolean) => {
    changeCollaboration((meta, now) => {
      const by = authorRef.current
      const summary = t(resolved ? 'geschiedenis.opmerkingOpgelost' : 'geschiedenis.opmerkingHeropend')
      return withCollaboration(
        meta,
        appendHistory(historyOf(meta), { by, at: now.toISOString(), summary }),
        setCommentResolved(commentsOf(meta), id, resolved, now.toISOString()),
      )
    })
  }, [changeCollaboration])

  /**
   * Verwijdert een opmerking, ook uit het bestand (dataminimalisatie, ADR-0001). Ongedaan maken kan.
   * Er blijft een grafsteen zonder tekst of naam, zodat de tekst niet terugkomt als een oudere
   * kopie van hetzelfde document opent terwijl deze versie nog open staat en dus samengevoegd
   * wordt (#93). Waarom de UI niet meer belooft: opent een oudere kopie zonder dat deze versie
   * open staat (ander plan ertussen, of modus `shared` zonder autosave), dan wordt er niets
   * samengevoegd en staat de tekst er weer. De oudere kopie zelf bevat de tekst ook nog. De
   * bevestigingstekst zegt dat daarom eerlijk (ADR-0001, ADR-0007).
   */
  const deleteComment = useCallback((id: string) => {
    changeCollaboration((meta, now) =>
      withCollaboration(
        meta,
        appendHistory(historyOf(meta), { by: authorRef.current, at: now.toISOString(), summary: t('geschiedenis.opmerkingVerwijderd') }),
        removeComment(commentsOf(meta), id, now.toISOString()),
      ),
    )
  }, [changeCollaboration])

  /**
   * Replaces the whole plan (open file, new plan, example). Undoable. Without `meta` it is a new
   * document; with `meta` (from an opened file) its envelope fields and unknown fields are kept.
   * Leaves read-only mode. Ignored while loading: the loaded plan would overwrite it.
   * `fromEncryptedFile`: the plan came from an encrypted file (#12, §4.1); every other replace
   * (plain file, new plan, example) clears that flag, also for the same document id.
   *
   * Opent een bestand met hetzelfde document-id als het lopende plan, dan is het een andere
   * versie van hetzelfde document (bv. de kopie van een collega). Waarom samenvoegen: anders
   * verdwijnen de opmerkingen en geschiedenis van de versie die nu open staat (#24, ADR-0006
   * laag 1). Alleen die twee lijsten worden samengevoegd, en dat is puur toevoegen. De inhoud
   * van het plan komt uit het geopende bestand, zoals voorheen; kiezen tussen twee versies van de
   * inhoud hoort bij het samenvoegscherm (laag 2) en niet bij dit issue. Ongedaan maken brengt de
   * vorige toestand volledig terug.
   */
  const replace = useCallback((plan: FamilyPlan, meta?: DocumentMeta, opts?: { fromEncryptedFile?: boolean }) => {
    if (statusRef.current !== 'ready') return
    // Licentie in alleen-lezen (#19): een bestand openen (met `meta`) mag altijd, een nieuw of
    // voorbeeldplan maken (zonder `meta`) is bewerken.
    if (meta === undefined && licenseReadOnlyRef.current) return
    lastKey.current = null
    setReadOnlyBoth(null)
    setHistory((h) => {
      const sameDocument = meta !== undefined && plan.id === h.present.plan.id
      return {
        past: [...h.past, h.present].slice(-HISTORY_LIMIT),
        // Geen `example`: een geopend bestand (ook een bewaarde kopie van het voorbeeld) of een
        // nieuw plan is altijd een gewoon plan dat bewaard wordt.
        present: {
          plan: normalizePlan(plan),
          meta: meta === undefined ? newDocumentMeta() : sameDocument ? mergeDocumentMeta(meta, h.present.meta) : meta,
          fromEncryptedFile: opts?.fromEncryptedFile === true,
        },
        future: [],
      }
    })
  }, [setReadOnlyBoth])

  /**
   * Shows a plan from a newer version without making it editable, and without saving it.
   * `fromEncryptedFile`: het plan kwam uit een versleuteld bestand (#12 §4.1). Zonder die optie
   * geldt het als klaar: een vorig alleen-lezen plan geeft zijn herkomst niet door.
   */
  const openReadOnly = useCallback((plan: FamilyPlan, opts?: { fromEncryptedFile?: boolean }) => {
    lastKey.current = null
    setReadOnlyBoth({ plan, fromEncryptedFile: opts?.fromEncryptedFile === true })
  }, [setReadOnlyBoth])

  /** Back to the own plan (which was never touched while read-only). */
  const closeReadOnly = useCallback(() => setReadOnlyBoth(null), [setReadOnlyBoth])

  /**
   * Opent het voorbeeldplan als niet-opgeslagen plan (#104): niets naar IndexedDB (ook niet via de
   * autosave), niets naar de recente lijst. Het gaat in de ongedaan-maken-geschiedenis, dus
   * "Ongedaan maken" brengt een eerder plan terug. Ignored while loading.
   */
  const openExample = useCallback((plan: FamilyPlan) => {
    if (statusRef.current !== 'ready') return
    lastKey.current = null
    setReadOnlyBoth(null)
    setHistory((h) => ({
      past: [...h.past, h.present].slice(-HISTORY_LIMIT),
      present: { plan: normalizePlan(plan), meta: newDocumentMeta(), example: true },
      future: [],
    }))
  }, [setReadOnlyBoth])

  /**
   * Leest alleen de titel van een bewaard document, zonder het te openen (#104, spec startscherm
   * §2 en §5.4): de titel staat niet in de recente lijst maar in het document zelf. De titel
   * gaat nergens heen behalve naar de zichtbare tekst van het startscherm.
   */
  const peekStored = useCallback(async (id: string): Promise<{ title: string } | 'niet-gevonden' | 'mislukt'> => {
    try {
      const { text } = await store.open({ connector: 'indexeddb', id, name: RECORD_NAME, etag: '' })
      return { title: openText(text).plan.familyMember.name.trim() }
    } catch (error) {
      return error instanceof NotFoundError ? 'niet-gevonden' : 'mislukt'
    }
  }, [store])

  /**
   * Opent een document dat in IndexedDB staat (voor "Verder met je laatste plan", #104).
   * Geeft 'niet-gevonden' als het er niet (meer) staat, en 'mislukt' bij elke andere fout.
   * Alleen een vaste code gaat terug naar de aanroeper, nooit inhoud.
   */
  const openStored = useCallback(async (id: string): Promise<'ok' | 'niet-gevonden' | 'mislukt'> => {
    if (statusRef.current !== 'ready') return 'mislukt'
    try {
      const { ref, text } = await store.open({ connector: 'indexeddb', id, name: RECORD_NAME, etag: '' })
      const opened = openText(text)
      // De herkomstvlag (#12 §4.1) opnieuw lezen, zoals bij de start: een plan uit een versleuteld
      // bestand dat via "Verder met je laatste plan" (#104) terugkomt, mag "Bewaren als bestand"
      // en de exports niet zonder bevestiging als klare tekst laten wegschrijven. Waarom ook
      // vóór de alleen-lezen-tak: PNG, SVG en afdrukken tonen ook een alleen-lezen plan.
      const origin = await readOriginFor(opened.plan.id)
      if (opened.readOnly) {
        openReadOnly(opened.plan, { fromEncryptedFile: origin === opened.plan.id })
        return 'ok'
      }
      const doc: Doc = { plan: opened.plan, meta: opened.meta, fromEncryptedFile: origin === opened.plan.id }
      persistedOrigin.current = origin
      lastKey.current = null
      setReadOnlyBoth(null)
      currentRef.current = ref
      persisted.current = doc
      setStoredId(ref.id)
      setSavedAt(ref.updatedAt ? new Date(ref.updatedAt) : null)
      setHistory((h) => ({ past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: doc, future: [] }))
      return 'ok'
    } catch (error) {
      logError('Opnieuw openen mislukt', error)
      return error instanceof NotFoundError ? 'niet-gevonden' : 'mislukt'
    }
  }, [store, openReadOnly, setReadOnlyBoth, readOriginFor])

  /** One autosave. Runs inside the queue, so never two at the same time. */
  const saveOne = useCallback(async (doc: Doc) => {
    let json: string
    try {
      // One serialization for both saving and measuring (ADR-0003 punt 6 size limits).
      json = serializeForStorage(doc)
    } catch (error) {
      logError('Automatisch bewaren mislukt', error)
      setSaveError(errorName(error))
      setSavedAt(null)
      return
    }
    setBytes(planBytes(json))
    const cur = currentRef.current
    // De herkomstvlag gaat in dezelfde transactie als het plan: er is nooit een bewaard plan uit
    // een versleuteld bestand zonder vlag (#12, §4.1).
    const origin = doc.fromEncryptedFile ? doc.plan.id : undefined
    try {
      let ref: DocumentRef
      if (cur && cur.id === doc.plan.id) {
        ref = origin === persistedOrigin.current
          ? await store.save(json, { ref: cur, ifMatch: cur.etag })
          : await store.saveAtomic(json, { ref: cur, ifMatch: cur.etag }, { meta: { [ENCRYPTED_ORIGIN_KEY]: origin } })
      } else {
        // Een ander document (bestand geopend, nieuw plan, voorbeeld, of de eerste save): het
        // nieuwe record aanmaken, `current` verzetten en het vorige verwijderen, in één
        // transactie. Zo blijven er geen verborgen kopieën van persoonsgegevens achter, en is er
        // nooit een moment zonder bewaard plan.
        // Waarom `metaEquals` op `current`: alleen verzetten als `current` nog wijst naar wat dit
        // tabblad het laatst zag (of nog afwezig is). Anders zou een tweede tabblad stil zijn
        // plan als `current` zetten en het plan van het eerste als onbereikbaar wees-record
        // achterlaten. Het vorige record alleen verwijderen als het er nog onveranderd staat
        // (etag; een verdwenen record is ook een conflict). Bij een conflict beslist de
        // gebruiker na herladen (ADR-0006).
        ref = await store.saveAtomic(
          json,
          { id: doc.plan.id, name: RECORD_NAME },
          {
            meta: { [CURRENT_KEY]: doc.plan.id, [ENCRYPTED_ORIGIN_KEY]: origin },
            metaEquals: { [CURRENT_KEY]: cur?.id },
            remove: cur ? [{ id: cur.id, etag: cur.etag }] : [],
          },
        )
      }
      currentRef.current = ref
      persisted.current = doc
      persistedOrigin.current = origin
      setStoredId(ref.id)
      setSavedAt(new Date())
      setSaveError(null)
    } catch (error) {
      // Only the type is logged: messages may quote data (ADR-0001).
      logError('Automatisch bewaren mislukt', error)
      const name = errorName(error)
      if (error instanceof ConflictError) {
        // Een ander tabblad bewaarde dit plan (of verving het). Overschrijven zou zijn werk
        // wissen; zelf samenvoegen doen we niet (ADR-0006). Herladen beslist de gebruiker.
        // Ook de opmerkingen en de geschiedenis worden hier dus niet samengevoegd: dat hoort bij
        // het samenvoegscherm (#23, zie #93).
        stopped.current = true
        pending.current = null
        setConflict(true)
      } else {
        // Usually QuotaExceededError. The UI shows a Notice, and no longer claims the plan is stored.
        setSaveError(name)
      }
      setSavedAt(null)
    }
  }, [store])

  const scheduleSave = useCallback((doc: Doc) => {
    const queued = pending.current !== null
    pending.current = doc
    // A task that has not started yet will pick up the newest doc.
    if (queued) return
    queue.current = queue.current.then(async () => {
      const next = pending.current
      pending.current = null
      if (next && !stopped.current) await saveOne(next)
    })
  }, [saveOne])

  /** Forgets everything: IndexedDB, localStorage leftovers, undo history and the current plan. */
  const wipe = useCallback(async (): Promise<void> => {
    // De licentiecache in het geheugen moet ook stoppen met bewaren (license.ts).
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('binnenzak:gewist'))
    // Ook de gedeelde instellingen van de launcher (#106, shell.md §2.2): wie de gegevens van dit
    // toestel wist, verwacht geen keuze meer terug te zien. Geen inhoud, maar wel een spoor van gebruik.
    for (const k of [DOCUMENT_KEY, LEGACY_KEY, ...LOCAL_STORAGE_KEYS, ...Object.values(SETTING_KEYS)]) {
      try {
        storage.removeItem(k)
      } catch {
        // Niets te wissen als localStorage niet bereikbaar is.
      }
    }
    const fresh = freshDoc()
    lastKey.current = null
    pending.current = null
    persisted.current = fresh
    currentRef.current = null
    persistedOrigin.current = undefined
    stopped.current = false
    setHistory({ past: [], present: fresh, future: [] })
    setReadOnlyBoth(null)
    setStoredId(null)
    // The protected document is gone, so autosave may write again; also after a conflict.
    setBlocked(null)
    setConflict(false)
    setSavedAt(null)
    // No autosave follows a wipe, so reset what the last one measured.
    setBytes(0)
    setSaveError(null)
    setRecovered([])
    setBackupTrimmed(false)
    setRemovedImages(0)
    // After a save that may still be running: otherwise it would write the plan back.
    const run = queue.current.then(() => store.clear())
    queue.current = run.catch(() => {})
    // Waarom alleen NotSupportedError ingeslikt wordt (#76, ADR-0007): dan heeft deze browser
    // helemaal geen IndexedDB, dus er kan daar ook niets staan. De toestand `unavailable` zegt
    // dat niet: die volgt ook uit een tijdelijke fout (geblokkeerde upgrade, UnknownError na een
    // crash, een mislukte readback) terwijl een plan en back-ups nog in IndexedDB staan. Elke
    // andere fout gaat dus door naar de aanroeper, die "wissen mislukt" meldt in plaats van een
    // vals "alles gewist" op een gedeeld toestel. localStorage is hierboven al gewist.
    await run.catch((error: unknown) => {
      if (errorName(error) !== 'NotSupportedError') throw error
    })
    // Alles is gewist (localStorage en IndexedDB, of IndexedDB bestaat niet): de melding
    // 'opslag niet beschikbaar' mag niet meer naar 'Gegevens wissen' verwijzen (ADR-0007). Pas na
    // het slagen: faalde het wissen, dan gooide `await` hierboven en blijft de verwijzing staan.
    setDeviceContent(false)
  }, [store, storage, setReadOnlyBoth])

  const undo = useCallback(() => {
    if (editBlocked()) return
    lastKey.current = null
    setHistory((h) =>
      h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h,
    )
  }, [editBlocked])

  const redo = useCallback(() => {
    if (editBlocked()) return
    lastKey.current = null
    setHistory((h) =>
      h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h,
    )
  }, [editBlocked])

  /** The current plan as a `.binnenzak` file (sanitized). Throws a FormatError when it cannot. */
  const fileText = useCallback(
    (opts: { withoutComments?: boolean } = {}) =>
      serializePlan(history.present.plan, history.present.meta, { withoutCollaboration: opts.withoutComments }),
    [history.present],
  )

  /**
   * Verwijdert een back-up uit IndexedDB, nadat de gebruiker ze bewaarde of niet meer nodig heeft.
   * Waarom geen "verbergen" zonder verwijderen: dan bleef een kopie van persoonsgegevens
   * onzichtbaar op het toestel staan (ADR-0001, ADR-0007). Gooit bij een opslagfout; de lijst
   * verandert dan niet.
   */
  const deleteRecovered = useCallback(async (r: Recovered): Promise<void> => {
    if (r.id !== undefined) await store.deleteBackup(r.id)
    setRecovered((list) => list.filter((x) => x !== r))
  }, [store])

  // Autosave shortly after the last change. Only to IndexedDB, never to a file.
  useEffect(() => {
    if (status !== 'ready' || blocked || conflict || unavailable) return
    // Het voorbeeld wordt nooit bewaard, ook niet als iemand het aanpast of als ongedaan maken het
    // terugbrengt (#104, B-18): de markering hangt aan het Doc zelf.
    if (history.present.example) return
    // Nothing changed since loading or the last save: do not rewrite what is stored.
    if (history.present === persisted.current) return
    const doc = history.present
    const timer = setTimeout(() => scheduleSave(doc), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [history.present, status, blocked, conflict, unavailable, scheduleSave])

  /**
   * Schrijft een openstaande autosave nu weg (#104): vóór het wisselen naar een ander plan mag de
   * timer van 800 ms de laatste wijziging niet verliezen. Doet niets als autosave niet mag (voorbeeld,
   * geblokkeerd, conflict) of er niets te bewaren is. Resolve als de bewaring klaar is.
   */
  const latest = useRef({ history, status, blocked, conflict, unavailable })
  useEffect(() => {
    latest.current = { history, status, blocked, conflict, unavailable }
  })
  const flushSave = useCallback(async (): Promise<void> => {
    const { history: h, status: st, blocked: bl, conflict: co, unavailable: un } = latest.current
    if (st !== 'ready' || bl || co || un || h.present.example || h.present === persisted.current) return
    scheduleSave(h.present)
    await queue.current
  }, [scheduleSave])

  return {
    flushSave,
    /** 'loading' until the stored plan is known; nothing is editable or saved before that. */
    status,
    /** What the app shows: the read-only plan when one is open, otherwise the own plan. */
    plan: readOnly?.plan ?? history.present.plan,
    /** The own, editable plan (also while a read-only plan is shown). */
    documentPlan: history.present.plan,
    /** Id of the own document (the envelope id). */
    documentId: history.present.plan.id,
    /**
     * The own document came from an encrypted file (#12, §4.1), also after a reload: "Bewaren
     * als bestand" then proposes the encrypted export instead of a plain copy.
     */
    fromEncryptedFile: history.present.fromEncryptedFile === true,
    readOnly: readOnly !== null,
    /**
     * Het getoonde alleen-lezen plan kwam uit een versleuteld bestand (#12 §4.1), ook na herladen
     * en via "Verder". False zonder alleen-lezen plan. Los van `fromEncryptedFile` (het eigen plan).
     */
    readOnlyFromEncryptedFile: readOnly?.fromEncryptedFile === true,
    /** Licentie in alleen-lezen (#19): bewerken uit, openen en exporteren aan. */
    licenseReadOnly,
    /** Set when autosave is off for this session, with the reason (a FormatError code). */
    autosaveBlocked: blocked,
    /** Another tab changed this plan: autosave is off until the user reloads. */
    autosaveConflict: conflict,
    /** IndexedDB cannot be used (error name): autosave is off this session. */
    storageUnavailable: unavailable,
    /**
     * Bij `storageUnavailable`: kan er nog inhoud van een plan op dit toestel staan (localStorage,
     * ook onleesbaar of nieuwer, of IndexedDB)? Alleen false als beide aantoonbaar leeg zijn.
     */
    storageDeviceContent: deviceContent,
    update,
    /** Posities van de kaarten (#130): zetten, wissen, alles wissen. Elk één undo-stap. */
    setPosition,
    clearPosition,
    clearAllPositions,
    /** De gekozen weergave in het plan (#158): één undo-stap, niets in eigen opslag. */
    setView,
    /** Opmerkingen en geschiedenis van het eigen document (#24). */
    /** Envelopvelden van het eigen document (voor tests en samenvoegen). */
    documentMeta: history.present.meta,
    // Grafstenen van verwijderde opmerkingen blijven in het bestand, maar niet op het scherm.
    comments: visibleComments(commentsOf(history.present.meta)),
    fileHistory: historyOf(history.present.meta),
    author,
    setAuthor,
    addComment,
    resolveComment,
    deleteComment,
    replace,
    openExample,
    openStored,
    peekStored,
    /** Is het getoonde eigen plan het niet-opgeslagen voorbeeld? (#104) */
    isExample: history.present.example === true,
    /** Was er bij de start geen bewaard plan? Null tot de start klaar is. */
    startedEmpty,
    /** Id van het document dat in IndexedDB staat, of null (#104). */
    storedId,
    openReadOnly,
    closeReadOnly,
    wipe,
    undo,
    redo,
    fileText,
    canUndo: !readOnly && !licenseReadOnly && history.past.length > 0,
    canRedo: !readOnly && !licenseReadOnly && history.future.length > 0,
    savedAt,
    /** Images removed from the stored plan while loading it (external URLs), for a one-time notice. */
    loadRemovedImages: removedImages,
    /** Size of the plan as UTF-8 `.binnenzak` JSON at the last autosave (0 before the first one). */
    planBytes: bytes,
    /** Error type of the last failed autosave, or null when the last one succeeded. */
    saveError,
    /**
     * All backups on this device (content that could not be opened, or leftovers of an older
     * version), shown at every start until the user deletes them.
     */
    recovered,
    deleteRecovered,
    /** Een oudere back-up viel weg wegens de limiet (B-32): de app zegt dat, zonder inhoud. */
    backupTrimmed,
  }
}
