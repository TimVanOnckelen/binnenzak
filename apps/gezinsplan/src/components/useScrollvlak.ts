import { useSyncExternalStore } from 'react'

/*
 * Boven deze breedte scrolt `.view-pane` zelf (app.css). Alleen dan is het een tabstop met een
 * naam (axe: scrollable-region-focusable); daaronder scrolt de pagina en hoeft het niet.
 */
const QUERY = '(min-width: 961px)'
const subscribe = (cb: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const snapshot = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(QUERY).matches

/** De props voor het scrollvlak van een weergave: leeg als het vlak niet zelf scrolt. */
export function useScrollvlakProps(naam: string): { role?: 'region'; tabIndex?: 0; 'aria-label'?: string } {
  const scrolt = useSyncExternalStore(subscribe, snapshot, () => false)
  return scrolt ? { role: 'region', tabIndex: 0, 'aria-label': naam } : {}
}
