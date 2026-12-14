import { useCallback, useEffect, useRef, useState } from 'react'
import { isFormatError, type FormatErrorCode } from '@binnenzak/core'
import type { FamilyPlan } from './types'
import { emptyPlan, normalizePlan } from './model'
import { planBytes } from './planSize'
import { newDocumentMeta, serializePlan, type DocumentMeta, type OpenedPlan } from './format/gezinsplan'
import { DOCUMENT_KEY, LEGACY_KEY, errorName, persistDocument, startFromStorage } from './format/localStorageMigration'

const HISTORY_LIMIT = 100
// Consecutive updates with the same key within this window form one undo step
// (e.g. typing in one field), instead of one step per keystroke.
const COALESCE_MS = 1500

/** A plan plus what the file format keeps around it (envelope fields, unknown fields). */
interface Doc {
  plan: FamilyPlan
  meta: DocumentMeta
}

/** Read-only view of a file from a newer version (spec §4). Never in the undo history, never saved. */
interface ReadOnlyDoc {
  plan: FamilyPlan
}

interface Initial {
  doc: Doc
  readOnly: ReadOnlyDoc | null
  removedImages: number
  /** Why autosave must stay off this session: the stored document may not be overwritten. */
  blocked: FormatErrorCode | null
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

function loadInitial(): Initial {
  const state = startFromStorage(localStorage, {
    serialize: (o: OpenedPlan) => serializeForStorage({ plan: o.plan, meta: o.meta }),
  })
  switch (state.kind) {
    case 'empty':
      return { doc: freshDoc(), readOnly: null, removedImages: 0, blocked: null }
    case 'loaded':
      // Autosaves from before #51 can still hold external images; the report lets the UI say so.
      return {
        doc: { plan: state.opened.plan, meta: state.opened.meta },
        readOnly: null,
        removedImages: state.opened.removedImages,
        blocked: null,
      }
    case 'blocked':
      return {
        doc: freshDoc(),
        readOnly: state.opened ? { plan: state.opened.plan } : null,
        removedImages: 0,
        blocked: state.code,
      }
  }
}

interface History {
  past: Doc[]
  present: Doc
  future: Doc[]
}

/** Every key this app writes to the browser's local storage. Listed in the privacy statement. */
export const STORAGE_KEYS = [DOCUMENT_KEY, 'gezinsplan_page_size', 'gezinsplan_page_orientation']

export function usePlanStore() {
  const [initial] = useState(loadInitial)
  const [history, setHistory] = useState<History>(() => ({ past: [], present: initial.doc, future: [] }))
  const [readOnly, setReadOnly] = useState<ReadOnlyDoc | null>(initial.readOnly)
  // Blocking lasts the whole session (until a wipe): the newer document is still in storage.
  const [blocked, setBlocked] = useState<FormatErrorCode | null>(initial.blocked)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [bytes, setBytes] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  const lastKey = useRef<{ key: string; at: number } | null>(null)
  const skipSave = useRef(false)
  // Mirrors `readOnly` synchronously, so a change sent right after opening is already refused.
  const readOnlyRef = useRef(initial.readOnly)
  const setReadOnlyBoth = useCallback((next: ReadOnlyDoc | null) => {
    readOnlyRef.current = next
    setReadOnly(next)
  }, [])

  /** Applies `recipe` to a deep copy of the plan. Never mutates the current state. No-op while read-only. */
  const update = useCallback((recipe: (draft: FamilyPlan) => void, key?: string) => {
    // Read-only means read-only: also when an editor would still send a change (spec §4).
    if (readOnlyRef.current) return
    setHistory((h) => {
      const draft = structuredClone(h.present.plan)
      recipe(draft)
      draft.updatedAt = new Date()
      const now = Date.now()
      const coalesce = key && lastKey.current?.key === key && now - lastKey.current.at < COALESCE_MS
      lastKey.current = key ? { key, at: now } : null
      return {
        past: coalesce ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT),
        present: { plan: draft, meta: h.present.meta },
        future: [],
      }
    })
  }, [])

  /**
   * Replaces the whole plan (open file, new plan, example). Undoable. Without `meta` it is a new
   * document; with `meta` (from an opened file) its envelope fields and unknown fields are kept.
   * Leaves read-only mode.
   */
  const replace = useCallback((plan: FamilyPlan, meta?: DocumentMeta) => {
    lastKey.current = null
    setReadOnlyBoth(null)
    setHistory((h) => ({
      past: [...h.past, h.present].slice(-HISTORY_LIMIT),
      present: { plan: normalizePlan(plan), meta: meta ?? newDocumentMeta() },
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

  /** Forgets everything: storage (also the old key), undo history and the current plan. */
  const wipe = useCallback(() => {
    ;[...STORAGE_KEYS, LEGACY_KEY].forEach((k) => localStorage.removeItem(k))
    lastKey.current = null
    skipSave.current = true
    setHistory({ past: [], present: freshDoc(), future: [] })
    setReadOnlyBoth(null)
    // The newer document is gone, so autosave may write again.
    setBlocked(null)
    setSavedAt(null)
    // No autosave follows a wipe, so reset what the last one measured.
    setBytes(0)
    setSaveError(null)
  }, [setReadOnlyBoth])

  const undo = useCallback(() => {
    if (readOnlyRef.current) return
    lastKey.current = null
    setHistory((h) =>
      h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h,
    )
  }, [])

  const redo = useCallback(() => {
    if (readOnlyRef.current) return
    lastKey.current = null
    setHistory((h) =>
      h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h,
    )
  }, [])

  /** The current plan as a `.binnenzak` file (sanitized). Throws a FormatError when it cannot. */
  const fileText = useCallback(() => serializePlan(history.present.plan, history.present.meta), [history.present])

  // Autosave shortly after the last change.
  useEffect(() => {
    if (skipSave.current) {
      // Right after wiping: don't write an empty plan back to storage.
      skipSave.current = false
      return
    }
    // A document from a newer version is in storage: overwriting it would lose data (spec §4).
    if (blocked) return
    const timer = setTimeout(() => {
      try {
        // One serialization for both saving and measuring (ADR-0003 punt 6 size limits).
        const json = serializeForStorage(history.present)
        setBytes(planBytes(json))
        persistDocument(localStorage, json)
        setSavedAt(new Date())
        setSaveError(null)
      } catch (error) {
        // Usually QuotaExceededError (~5 million characters per origin). Only the type is
        // logged: messages may quote data (ADR-0001). The UI shows a Notice, and no longer
        // claims the plan is stored on this device.
        const name = errorName(error)
        console.error('Automatisch bewaren mislukt:', name)
        setSaveError(name)
        setSavedAt(null)
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [history.present, blocked])

  return {
    /** What the app shows: the read-only plan when one is open, otherwise the own plan. */
    plan: readOnly?.plan ?? history.present.plan,
    /** The own, editable plan (also while a read-only plan is shown). */
    documentPlan: history.present.plan,
    readOnly: readOnly !== null,
    /** Set when autosave is off for this session, with the reason (a FormatError code). */
    autosaveBlocked: blocked,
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
    loadRemovedImages: initial.removedImages,
    /** Size of the plan as UTF-8 `.binnenzak` JSON at the last autosave (0 before the first one). */
    planBytes: bytes,
    /** Error type of the last failed autosave, or null when the last one succeeded. */
    saveError,
  }
}
