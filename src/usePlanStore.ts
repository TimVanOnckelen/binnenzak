import { useCallback, useEffect, useRef, useState } from 'react'
import type { FamilyPlan } from './types'
import { emptyPlan, normalizePlan, normalizePlanReport, type NormalizeReport } from './model'
import { planBytes } from './planSize'

const STORAGE_KEY = 'gezinsplan_autosave'
const HISTORY_LIMIT = 100
// Consecutive updates with the same key within this window form one undo step
// (e.g. typing in one field), instead of one step per keystroke.
const COALESCE_MS = 1500

function loadInitial(): NormalizeReport {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    // Autosaves from before #51 can still hold external images; the report lets the UI say so.
    if (saved) return normalizePlanReport(JSON.parse(saved))
  } catch (error) {
    // Only the error type: a SyntaxError from JSON.parse quotes part of the plan (ADR-0001).
    console.error('Kon het bewaarde plan niet laden:', error instanceof Error ? error.name : 'onbekende fout')
  }
  return { plan: emptyPlan(), removedImages: 0 }
}

interface History {
  past: FamilyPlan[]
  present: FamilyPlan
  future: FamilyPlan[]
}

/** Every key this app writes to the browser's local storage. Listed in the privacy statement. */
export const STORAGE_KEYS = [STORAGE_KEY, 'gezinsplan_page_size', 'gezinsplan_page_orientation']

export function usePlanStore() {
  const [initial] = useState(loadInitial)
  const [history, setHistory] = useState<History>(() => ({ past: [], present: initial.plan, future: [] }))
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [bytes, setBytes] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  const lastKey = useRef<{ key: string; at: number } | null>(null)
  const skipSave = useRef(false)

  /** Applies `recipe` to a deep copy of the plan. Never mutates the current state. */
  const update = useCallback((recipe: (draft: FamilyPlan) => void, key?: string) => {
    setHistory((h) => {
      const draft = structuredClone(h.present)
      recipe(draft)
      draft.updatedAt = new Date()
      const now = Date.now()
      const coalesce = key && lastKey.current?.key === key && now - lastKey.current.at < COALESCE_MS
      lastKey.current = key ? { key, at: now } : null
      return {
        past: coalesce ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT),
        present: draft,
        future: [],
      }
    })
  }, [])

  /** Replaces the whole plan (load file, new plan, code editor). Undoable. */
  const replace = useCallback((plan: FamilyPlan) => {
    lastKey.current = null
    setHistory((h) => ({ past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: normalizePlan(plan), future: [] }))
  }, [])

  /** Forgets everything: storage, undo history and the current plan. */
  const wipe = useCallback(() => {
    STORAGE_KEYS.forEach((k) => localStorage.removeItem(k))
    lastKey.current = null
    skipSave.current = true
    setHistory({ past: [], present: emptyPlan(), future: [] })
    setSavedAt(null)
    // No autosave follows a wipe, so reset what the last one measured.
    setBytes(0)
    setSaveError(null)
  }, [])

  const undo = useCallback(() => {
    lastKey.current = null
    setHistory((h) =>
      h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h,
    )
  }, [])

  const redo = useCallback(() => {
    lastKey.current = null
    setHistory((h) =>
      h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h,
    )
  }, [])

  // Autosave shortly after the last change.
  useEffect(() => {
    if (skipSave.current) {
      // Right after wiping: don't write an empty plan back to storage.
      skipSave.current = false
      return
    }
    const timer = setTimeout(() => {
      // One stringify for both saving and measuring (ADR-0003 punt 6 size limits).
      const json = JSON.stringify(history.present)
      setBytes(planBytes(json))
      try {
        localStorage.setItem(STORAGE_KEY, json)
        setSavedAt(new Date())
        setSaveError(null)
      } catch (error) {
        // Usually QuotaExceededError (~5 million characters per origin). Only the type is
        // logged: messages may quote data (ADR-0001). The UI shows a Notice, and no longer
        // claims the plan is stored on this device.
        // DOMException is not an Error subclass in every environment; read the name directly.
        const name = typeof (error as { name?: unknown })?.name === 'string' ? (error as { name: string }).name : 'onbekende fout'
        console.error('Automatisch bewaren mislukt:', name)
        setSaveError(name)
        setSavedAt(null)
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [history.present])

  return {
    plan: history.present,
    update,
    replace,
    wipe,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    savedAt,
    /** Images removed from the autosave while loading it (external URLs), for a one-time notice. */
    loadRemovedImages: initial.removedImages,
    /** Size of the plan as UTF-8 JSON at the last autosave (0 before the first one). */
    planBytes: bytes,
    /** Error type of the last failed autosave, or null when the last one succeeded. */
    saveError,
  }
}
