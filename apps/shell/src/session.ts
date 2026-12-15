/*
 * De sessie van de shell tijdens het gebruik (#106, ADR-0007, B-01, B-46, shell.md §4.5).
 *
 * Bij de start bepaalt main.tsx de modus en wist ze in `shared`. Dit volgt wat er daarna gebeurt,
 * exact zoals Gezinsplan (deviceMode.ts), met hetzelfde kanaal en dezelfde parser uit core:
 * - `gedeeld` van een ander tabblad (de licentie legde `shared` op) terwijl deze pagina `personal`
 *   is: meteen `shared` (niets meer schrijven), wissen zonder sessionStorage, herladen.
 * - `beeindigd` van een ander tabblad (afmelden) terwijl deze pagina `shared` is: alles wissen,
 *   ook sessionStorage, en herladen.
 * - Inactiviteit in `shared`: na de waarschuwing alles wissen en herladen, alleen dit tabblad.
 *
 * Waarom `beeindigd` niet in `personal`: afmelden wist daar geen plannen (shell.md §4.4), en een
 * vals bericht van een script op deze origin zou anders de plannen van de gebruiker wissen
 * (gegevensverlies). Zo doet Gezinsplan het ook (useSessionEndedBroadcast alleen in `shared`).
 * Waarom de shell `gedeeld` en `beeindigd` niet zelf uitzendt: ze ontvangt alleen. Het bericht is
 * al bij alle tabbladen; opnieuw uitzenden kaatst rond.
 * Waarom inactiviteit niets uitzendt (B-46): in een ander tabblad kan iemand net aan het werk zijn.
 * Dat tabblad wist zich na zijn eigen inactiviteit. shell.md §4.5 spreekt van een bericht `gewist`
 * na de timer; dat botst met B-46 en met Gezinsplan, en ligt ter beslissing bij een mens.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  isSessionEndedMessage,
  isSharedModeMessage,
  openSessionChannel,
  watchIdle,
  type DeviceMode,
  type DevicePolicy,
  type IdleWatch,
  type SessionChannel,
} from '@binnenzak/core'
import { escalateShell, safe, wipeEverything, type MutableModeSource } from './policy'

/** Injecteerbaar voor tests. */
export interface ShellSessionDeps {
  openChannel?: () => SessionChannel | undefined
  /** Na `gedeeld`: markeren en wissen zonder sessionStorage. */
  escalate?: () => Promise<unknown>
  /** Na `beeindigd` of inactiviteit: alles wissen, ook sessionStorage. */
  end?: () => Promise<unknown>
  /**
   * Waarom herladen: alleen een nieuwe pagina heeft gegarandeerd niets meer in het geheugen
   * (thema, open dialogen) en start opnieuw met de wis-bij-start van `shared`.
   */
  reload?: () => void
}

export type EndReason = 'gedeeld' | 'beeindigd' | 'inactief'

export interface ShellSession {
  mode: DeviceMode
  /** Niet null: de pagina wist en herlaadt; de launcher toont dan niets meer. */
  ending: EndReason | null
  /** null zonder waarschuwing, anders de resterende tijd bij het begin ervan. */
  warningMsLeft: number | null
  /** "Ik werk verder". */
  extend: () => void
}

export function useShellSession(
  policy: DevicePolicy,
  modeSource: MutableModeSource,
  {
    openChannel = openSessionChannel,
    escalate = () => escalateShell(),
    end = () => wipeEverything(),
    reload = () => window.location.reload(),
  }: ShellSessionDeps = {},
): ShellSession {
  const mode = useSyncExternalStore(modeSource.subscribe, modeSource.get)
  const [ending, setEnding] = useState<EndReason | null>(null)
  const [warningMsLeft, setWarningMsLeft] = useState<number | null>(null)
  const deps = useRef({ openChannel, escalate, end, reload })

  // Het kanaal. Open zolang de pagina niet aan het wissen is; ook in `shared` (voor `beeindigd`).
  useEffect(() => {
    if (ending) return
    const channel = safe(deps.current.openChannel)
    if (!channel) return
    channel.onmessage = (e) => {
      // Onbetrouwbare invoer: alleen de exacte berichten uit core tellen.
      if (isSharedModeMessage(e.data) && modeSource.get() === 'personal') {
        // Synchroon, vóór de herrender: vanaf nu schrijft niets op deze pagina nog blijvend.
        modeSource.toShared()
        setEnding('gedeeld')
      } else if (isSessionEndedMessage(e.data) && modeSource.get() === 'shared') {
        setEnding('beeindigd')
      }
    }
    return () => {
      channel.onmessage = null
      safe(() => channel.close())
    }
  }, [ending, modeSource])

  // Inactiviteit: alleen in `shared`, elk tabblad apart (B-46), via de gedeelde bedrading uit core.
  const watchRef = useRef<IdleWatch | null>(null)
  useEffect(() => {
    if (mode !== 'shared' || ending) return
    const watch = watchIdle({
      timeoutMs: policy.idleTimeoutMs,
      onWarn: (ms) => setWarningMsLeft(ms),
      onResume: () => setWarningMsLeft(null),
      onExpire: () => {
        setWarningMsLeft(null)
        setEnding('inactief')
      },
    })
    watchRef.current = watch
    return () => {
      watch.stop()
      watchRef.current = null
    }
  }, [mode, ending, policy.idleTimeoutMs])

  // Het wissen zelf. In een effect en niet in de handler: dan is de launcher (en dus de open
  // verbinding van de recente lijst met `binnenzak-recent`) al weg, en houdt die het verwijderen
  // van de database niet tegen. Eén keer per pagina, ook als StrictMode het effect twee keer draait.
  const begun = useRef(false)
  useEffect(() => {
    if (!ending || begun.current) return
    begun.current = true
    const work = ending === 'gedeeld' ? deps.current.escalate : deps.current.end
    void Promise.resolve()
      .then(work)
      // Ook als het wissen (deels) mislukt: het geheugen moet weg. De nieuwe pagina wist in
      // `shared` bij de start opnieuw. Geen log: een browserfout kan inhoud citeren (ADR-0001).
      .catch(() => {})
      .finally(() => deps.current.reload())
  }, [ending])

  const extend = () => watchRef.current?.extend()
  return { mode, ending, warningMsLeft: ending ? null : warningMsLeft, extend }
}
