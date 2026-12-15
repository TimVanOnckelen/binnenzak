import { useSyncExternalStore } from 'react'

/** Smartphone-breedte (B-06, #16). Gelijk aan de breekpunt in app.css. */
export const PHONE_QUERY = '(max-width: 600px)'

const subscribe = (cb: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia(PHONE_QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const snapshot = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches

/** Alleen in de browser relevant; tijdens server-rendering (tests) is het nooit een smartphone. */
export const useIsPhone = (): boolean => useSyncExternalStore(subscribe, snapshot, () => false)
