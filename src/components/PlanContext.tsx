import { createContext, useContext } from 'react'
import type { FamilyPlan } from '../types'

export interface PlanContextValue {
  plan: FamilyPlan
  update: (recipe: (draft: FamilyPlan) => void, key?: string) => void
  /** Id of a point that should open in edit mode (just added). */
  focusId: string | null
  setFocusId: (id: string | null) => void
  /** Short message with an undo button. */
  notify: (message: string) => void
}

export const PlanContext = createContext<PlanContextValue | null>(null)

export const usePlan = (): PlanContextValue => {
  const ctx = useContext(PlanContext)
  if (!ctx) throw new Error('usePlan must be used inside PlanContext')
  return ctx
}
