import { useCallback, useEffect, useRef, useState } from 'react'
import { isFormatError, keyDatabaseName, type FormatErrorCode } from '@binnenzak/core'
import { ConflictError, databaseName, type DocumentRef, type LocalStore } from '@binnenzak/connectors'
import { getKeyring } from './keyring'
import type { FamilyPlan } from './types'
import { emptyPlan, normalizePlan } from './model'
import { planBytes } from './planSize'
import { APP_ID, newDocumentMeta, serializePlan, type DocumentMeta, type OpenedPlan } from './format/gezinsplan'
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

const HISTORY_LIMIT = 100
// Consecutive updates with the same key within this window form one undo step
// (e.g. typing in one field), instead of one step per keystroke.
const COALESCE_MS = 1500
const AUTOSAVE_MS = 600

/** A plan plus what the file format keeps around it (envelope fields, unknown fields). */
interface Doc {
  plan: FamilyPlan
  meta: DocumentMeta
  /**
   * Het document kwam uit een versleuteld bestand (#12, versleuteling.md §4.1). Waarom op het
   * Doc en niet los: ongedaan maken en opnieuw doen brengen zo ook de juiste herkomst terug.
   */
  fromEncryptedFile?: boolean
}

/** Read-only view of a file from a newer version (spec §4). Never in the undo history, never saved. */
interface ReadOnlyDoc {
  plan: FamilyPlan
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
 * Every key this app still writes to localStorage: only settings, never content (#11). Listed in
 * the cookie statement.
 */
export const LOCAL_STORAGE_KEYS = ['gezinsplan_page_size', 'gezinsplan_page_orientation']
/**
 * IndexedDB databases of this app: the plan itself, and (#12) the device key that encrypts it.
 * Listed in the cookie statement, and wiped in the shared-device mode.
 */
export const IDB_DATABASES = [databaseName(APP_ID), keyDatabaseName(APP_ID)]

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

export function usePlanStore(store: LocalStore = getDefaultStore(), storage: StorageLike = getLocalStorage()) {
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
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [bytes, setBytes] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [removedImages, setRemovedImages] = useState(0)
  const [recovered, setRecovered] = useState<Recovered[]>([])
  const lastKey = useRef<{ key: string; at: number } | null>(null)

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

  // Asynchronous start: migrate from localStorage once, then open the current document.
  useEffect(() => {
    let cancelled = false
    const apply = (state: StartState, origin?: string) => {
      if (cancelled) return
      let doc = freshDoc()
      currentRef.current = null
      persistedOrigin.current = origin
      switch (state.kind) {
        case 'loaded':
          doc = { plan: state.opened.plan, meta: state.opened.meta, fromEncryptedFile: origin === state.opened.plan.id }
          currentRef.current = state.ref
          setRemovedImages(state.opened.removedImages)
          setSavedAt(state.ref.updatedAt ? new Date(state.ref.updatedAt) : null)
          break
        case 'blocked':
          currentRef.current = state.ref ?? null
          setBlocked(state.code)
          if (state.opened) setReadOnlyBoth({ plan: state.opened.plan })
          break
        case 'unavailable':
          if (state.opened) {
            doc = { plan: state.opened.plan, meta: state.opened.meta }
            setRemovedImages(state.opened.removedImages)
          }
          setUnavailable(state.name)
          setSaveError(state.name)
          break
        case 'empty':
          break
      }
      setRecovered(state.recovered)
      setBytes(state.kind === 'empty' ? 0 : measure(doc))
      persisted.current = doc
      setHistory({ past: [], present: doc, future: [] })
      statusRef.current = 'ready'
      setStatus('ready')
    }
    // De herkomstvlag wordt gelezen vóór 'ready', zodat "Bewaren als bestand" ze nooit mist.
    const readOrigin = async (state: StartState): Promise<string | undefined> => {
      if (state.kind !== 'loaded') return undefined
      try {
        const v = await store.getMeta(ENCRYPTED_ORIGIN_KEY)
        return typeof v === 'string' ? v : undefined
      } catch (error) {
        // Waarom fail-closed: niet weten of het plan uit een versleuteld bestand kwam, mag nooit
        // een stille klare kopie geven. In het slechtste geval vraagt de app eens te veel om
        // een zin; de gebruiker kan dan nog bewust onversleuteld bewaren.
        console.error('Herkomst lezen mislukt:', errorName(error))
        return state.opened.plan.id
      }
    }
    startFromStores(storage, store, {
      serialize: (o: OpenedPlan) => serializeForStorage({ plan: o.plan, meta: o.meta }),
    }).then(async (state) => apply(state, await readOrigin(state)), (error: unknown) => {
      // startFromStores vangt zelf alles op; dit is een vangnet tegen een eeuwige laadtoestand.
      console.error('Starten mislukt:', errorName(error))
      apply({ kind: 'unavailable', name: errorName(error), recovered: [] })
    })
    return () => {
      cancelled = true
    }
  }, [store, storage, setReadOnlyBoth])

  /** Applies `recipe` to a deep copy of the plan. Never mutates the current state. No-op while read-only or loading. */
  const update = useCallback((recipe: (draft: FamilyPlan) => void, key?: string) => {
    // Read-only means read-only: also when an editor would still send a change (spec §4).
    if (readOnlyRef.current || statusRef.current !== 'ready') return
    setHistory((h) => {
      const draft = structuredClone(h.present.plan)
      recipe(draft)
      draft.updatedAt = new Date()
      const now = Date.now()
      const coalesce = key && lastKey.current?.key === key && now - lastKey.current.at < COALESCE_MS
      lastKey.current = key ? { key, at: now } : null
      return {
        past: coalesce ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT),
        present: { plan: draft, meta: h.present.meta, fromEncryptedFile: h.present.fromEncryptedFile },
        future: [],
      }
    })
  }, [])

  /**
   * Replaces the whole plan (open file, new plan, example). Undoable. Without `meta` it is a new
   * document; with `meta` (from an opened file) its envelope fields and unknown fields are kept.
   * Leaves read-only mode. Ignored while loading: the loaded plan would overwrite it.
   * `fromEncryptedFile`: the plan came from an encrypted file (#12, §4.1); every other replace
   * (plain file, new plan, example) clears that flag, also for the same document id.
   */
  const replace = useCallback((plan: FamilyPlan, meta?: DocumentMeta, opts?: { fromEncryptedFile?: boolean }) => {
    if (statusRef.current !== 'ready') return
    lastKey.current = null
    setReadOnlyBoth(null)
    setHistory((h) => ({
      past: [...h.past, h.present].slice(-HISTORY_LIMIT),
      present: { plan: normalizePlan(plan), meta: meta ?? newDocumentMeta(), fromEncryptedFile: opts?.fromEncryptedFile === true },
      future: [],
    }))
  }, [setReadOnlyBoth])

  /** Shows a plan from a newer version without making it editable, and without saving it. */
  const openReadOnly = useCallback((plan: FamilyPlan) => {
    lastKey.current = null
    setReadOnlyBoth({ plan })
  }, [setReadOnlyBoth])

  /** Back to the own plan (which was never touched while read-only). */
  const closeReadOnly = useCallback(() => setReadOnlyBoth(null), [setReadOnlyBoth])

  /** One autosave. Runs inside the queue, so never two at the same time. */
  const saveOne = useCallback(async (doc: Doc) => {
    let json: string
    try {
      // One serialization for both saving and measuring (ADR-0003 punt 6 size limits).
      json = serializeForStorage(doc)
    } catch (error) {
      console.error('Automatisch bewaren mislukt:', errorName(error))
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
      setSavedAt(new Date())
      setSaveError(null)
    } catch (error) {
      // Only the type is logged: messages may quote data (ADR-0001).
      const name = errorName(error)
      console.error('Automatisch bewaren mislukt:', name)
      if (error instanceof ConflictError) {
        // Een ander tabblad bewaarde dit plan (of verving het). Overschrijven zou zijn werk
        // wissen; zelf samenvoegen doen we niet (ADR-0006). Herladen beslist de gebruiker.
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
    for (const k of [DOCUMENT_KEY, LEGACY_KEY, ...LOCAL_STORAGE_KEYS]) {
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
    // The protected document is gone, so autosave may write again; also after a conflict.
    setBlocked(null)
    setConflict(false)
    setSavedAt(null)
    // No autosave follows a wipe, so reset what the last one measured.
    setBytes(0)
    setSaveError(null)
    setRecovered([])
    setRemovedImages(0)
    // After a save that may still be running: otherwise it would write the plan back.
    const run = queue.current.then(() => store.clear())
    queue.current = run.catch(() => {})
    await run
  }, [store, storage, setReadOnlyBoth])

  const undo = useCallback(() => {
    if (readOnlyRef.current || statusRef.current !== 'ready') return
    lastKey.current = null
    setHistory((h) =>
      h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h,
    )
  }, [])

  const redo = useCallback(() => {
    if (readOnlyRef.current || statusRef.current !== 'ready') return
    lastKey.current = null
    setHistory((h) =>
      h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h,
    )
  }, [])

  /** The current plan as a `.binnenzak` file (sanitized). Throws a FormatError when it cannot. */
  const fileText = useCallback(() => serializePlan(history.present.plan, history.present.meta), [history.present])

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
    // Nothing changed since loading or the last save: do not rewrite what is stored.
    if (history.present === persisted.current) return
    const doc = history.present
    const timer = setTimeout(() => scheduleSave(doc), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [history.present, status, blocked, conflict, unavailable, scheduleSave])

  return {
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
    /** Set when autosave is off for this session, with the reason (a FormatError code). */
    autosaveBlocked: blocked,
    /** Another tab changed this plan: autosave is off until the user reloads. */
    autosaveConflict: conflict,
    /** IndexedDB cannot be used (error name): autosave is off this session. */
    storageUnavailable: unavailable,
    update,
    replace,
    openReadOnly,
    closeReadOnly,
    wipe,
    undo,
    redo,
    fileText,
    canUndo: !readOnly && history.past.length > 0,
    canRedo: !readOnly && history.future.length > 0,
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
  }
}
