/*
 * Sluiten en terugkeren in de modus `shared` (#13, #76, ADR-0007; #172 verhuisd uit Gezinsplan,
 * deviceMode.ts).
 */
import { useEffect, useRef } from 'react'
import { browserWipeDeps, clearRenderedPlan, sessionEndedUrl, wipeOrigin, type WipeDeps, type WipeResult } from '@binnenzak/core'

export interface SharedLifecycleOptions {
  enabled: boolean
  /** Werk dat niet als bestand bewaard is: dan vraagt de browser om bevestiging voor het sluiten. */
  hasUnsavedWork: boolean
  /** Zet dat uit voor een navigatie die de app zelf start (afmelden, inactiviteit). */
  leaving: { current: boolean }
  /** De IndexedDB-databases van de app (zie browserWipeDeps in @binnenzak/core). */
  knownDatabases: readonly string[]
  /** Injecteerbaar voor tests. */
  wipe?: (deps: WipeDeps) => Promise<WipeResult>
  navigate?: (url: string) => void
}

/**
 * - Er staat niets blijvend, dus een gesloten tabblad is al gewist.
 * - Komt de pagina terug uit de back/forward-cache (Vorige na wegnavigeren), dan zit het document
 *   nog in het geheugen: wissen en herladen, zodat de volgende gebruiker het niet ziet.
 * - Met werk dat niet als bestand bewaard is, vraagt de browser om bevestiging voor het sluiten.
 *   `leaving` zet dat uit voor een navigatie die de app zelf start (afmelden, inactiviteit).
 */
export function useSharedLifecycle({
  enabled,
  hasUnsavedWork,
  leaving,
  knownDatabases,
  wipe = wipeOrigin,
  navigate = (url) => window.location.replace(url),
}: SharedLifecycleOptions) {
  // Waarom refs: de lijst en de injecties mogen elke render een nieuw object zijn zonder dat de
  // listeners opnieuw gezet worden.
  const depsRef = useLatest({ knownDatabases, wipe, navigate })
  useEffect(() => {
    if (!enabled) return
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      leaving.current = true
      const { knownDatabases: dbs, wipe: doWipe, navigate: go } = depsRef.current
      void doWipe(browserWipeDeps({ knownDatabases: dbs, withSession: true })).finally(() => go(sessionEndedUrl('tabblad')))
    }
    // Alleen als de pagina echt de bfcache in gaat: een pagehide zonder persisted (bv. een
    // geannuleerde navigatie, of iOS bij het wegzetten van een tabblad) mag het scherm niet leegmaken.
    const onPageHide = (e: PageTransitionEvent) => {
      if (e.persisted) clearRenderedPlan()
    }
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [enabled, leaving, depsRef])

  useEffect(() => {
    if (!enabled || !hasUnsavedWork) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return
      e.preventDefault()
      // Oudere Chrome-versies vragen ook returnValue.
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [enabled, hasUnsavedWork, leaving])
}

/** De laatste waarde, zonder dat een effect er opnieuw door draait. */
function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}
