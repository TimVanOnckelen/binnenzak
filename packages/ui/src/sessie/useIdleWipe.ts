/*
 * Wissen na inactiviteit, met een waarschuwing vooraf (#13, ADR-0007, WCAG 2.2.1; #172 verhuisd
 * uit Gezinsplan, deviceMode.ts). De bedrading (events, controles) staat in @binnenzak/core
 * (watchIdle), gedeeld met de shell.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { watchIdle, type IdleWatch } from '@binnenzak/core'

/**
 * `warningMsLeft` is null zonder waarschuwing, anders de resterende tijd bij het begin ervan.
 * Elk tabblad apart (B-46): activiteit en "Ik werk verder" gelden alleen voor dit tabblad en
 * worden bewust niet gedeeld. Waarom: anders blijft een vergeten tabblad van een vorige gebruiker
 * open zolang iemand anders in een ander tabblad werkt (ADR-0007, B-01).
 */
export function useIdleWipe(enabled: boolean, timeoutMs: number, onExpire: () => void) {
  const [warningMsLeft, setWarningMsLeft] = useState<number | null>(null)
  const watchRef = useRef<IdleWatch | null>(null)
  const expireRef = useRef(onExpire)
  useEffect(() => {
    expireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    if (!enabled) return
    const watch = watchIdle({
      timeoutMs,
      onWarn: (ms) => setWarningMsLeft(ms),
      onResume: () => setWarningMsLeft(null),
      onExpire: () => {
        setWarningMsLeft(null)
        expireRef.current()
      },
    })
    watchRef.current = watch
    return () => {
      watch.stop()
      watchRef.current = null
    }
  }, [enabled, timeoutMs])

  const extend = useCallback(() => watchRef.current?.extend(), [])
  return { warningMsLeft, extend }
}
