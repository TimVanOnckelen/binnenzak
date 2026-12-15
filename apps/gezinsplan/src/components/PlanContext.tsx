import { createContext, useContext } from 'react'
import type { FamilyPlan } from '../types'

export interface PlanContextValue {
  plan: FamilyPlan
  update: (recipe: (draft: FamilyPlan) => void, key?: string) => void
  /** Id of a point that should open in edit mode (just added). */
  focusId: string | null
  setFocusId: (id: string | null) => void
  /** Short message with an undo button. */
  notify: (message: string, options?: { undo?: boolean }) => void
  /**
   * Current size of the plan as UTF-8 JSON, measured on demand (only when an image is added).
   * Stable function that always reads the latest plan, so editors can capture it once.
   */
  planBytes: () => number
}

export const PlanContext = createContext<PlanContextValue | null>(null)

export const usePlan = (): PlanContextValue => {
  const ctx = useContext(PlanContext)
  if (!ctx) throw new Error('usePlan must be used inside PlanContext')
  return ctx
}
