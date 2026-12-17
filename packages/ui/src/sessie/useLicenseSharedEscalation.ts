/*
 * Volgt de modus uit de licentietoken (#19, ADR-0007; #172 verhuisd uit Gezinsplan, deviceMode.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  escalateToShared,
  needsSharedEscalation,
  openSessionChannel,
  type DevicePolicy,
  type EscalateOptions,
  type SessionChannel,
} from '@binnenzak/core'
import { useSharedModeBroadcast } from './useSessionBroadcast'

export interface LicenseSharedEscalationOptions {
  /** De IndexedDB-databases van de app (zie browserWipeDeps in @binnenzak/core). */
  knownDatabases: readonly string[]
  /** Injecteerbaar voor tests. Standaard escalateToShared van @binnenzak/core met `knownDatabases`. */
  escalate?: (options: Omit<EscalateOptions, 'knownDatabases'>) => Promise<unknown>
  openChannel?: () => SessionChannel | undefined
}

/**
 * Legt de token `shared` op terwijl dit tabblad `personal` is, of meldt een ander tabblad dat,
 * dan wist dit tabblad meteen alles en herlaadt het in `shared`. Geeft `true` terug zodra dat
 * bezig is: de app toont het document dan niet meer (en bewaart het dus ook niet opnieuw).
 * Waarom niet wachten op de volgende start, zoals bij de licentiestate: een strengere state
 * mag de gebruiker niet midden in het werk buitensluiten, maar een strengere modus gaat over
 * wat er op het toestel blijft staan, en daar telt elke minuut.
 */
export function useLicenseSharedEscalation(
  policy: DevicePolicy,
  tokenMode: 'personal' | 'shared' | null,
  { knownDatabases, escalate, openChannel = openSessionChannel }: LicenseSharedEscalationOptions,
): boolean {
  const byToken = needsSharedEscalation(policy, tokenMode)
  const [byOtherTab, setByOtherTab] = useState(false)
  // Eén keer per pagina, ook als React het effect twee keer draait (StrictMode).
  const begun = useRef(false)
  const escalateRef = useRef(escalate ?? ((o: Omit<EscalateOptions, 'knownDatabases'>) => escalateToShared({ ...o, knownDatabases })))
  useEffect(() => {
    if (!byToken || begun.current) return
    begun.current = true
    void escalateRef.current({ announce: true })
  }, [byToken])
  const onShared = useCallback(() => {
    if (begun.current) return
    begun.current = true
    setByOtherTab(true)
    // Niet opnieuw uitzenden: het bericht is al bij alle tabbladen.
    void escalateRef.current({ announce: false })
  }, [])
  useSharedModeBroadcast(policy.mode !== 'shared', onShared, openChannel)
  return byToken || byOtherTab
}
