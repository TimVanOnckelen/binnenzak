import { findAspect, newDetail } from '../model'
import { usePlan } from './PlanContext'

/** Adds an empty point to a domain and opens it for typing. Returns the new id. */
export function useAddPoint() {
  const { update, setFocusId } = usePlan()
  return (aspectId: string, content = '', afterIndex?: number) => {
    const detail = newDetail(content)
    update((draft) => {
      const found = findAspect(draft, aspectId)
      if (!found) return
      const at = afterIndex === undefined ? found.aspect.details.length : afterIndex + 1
      found.aspect.details.splice(at, 0, detail)
    })
    setFocusId(detail.id)
    return detail.id
  }
}

