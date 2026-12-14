/*
 * De toestelmodus in de app (#13, ADR-0007, B-01).
 *
 * In de modus `shared` blijft er niets blijvend op het toestel: het plan leeft alleen in het
 * geheugen van dit tabblad, en bij de start, bij afmelden en na inactiviteit wordt alles van deze
 * origin gewist. De modus komt van de organisatie (config.json bij de build, later de
 * licentietoken); er is bewust geen schakelaar en geen URL-parameter om hem te wijzigen.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  createIdleTimer,
  parseDeviceConfig,
  resolveDevicePolicy,
  wipeOrigin,
  type DevicePolicy,
  type IdleTimer,
  type WipeDeps,
  type WipeResult,
} from '@binnenzak/core'
import { createMemoryConnector, type LocalStore } from '@binnenzak/connectors'
import { IDB_DATABASES, NO_STORAGE, getLocalStorage } from './usePlanStore'
import type { StorageLike } from './format/storageMigration'

/** Gezet door Vite `define` (vite.config.ts): de gevalideerde config.json, of null. */
declare const __BINNENZAK_DEVICE_POLICY__: unknown

/**
 * De policy van deze build. Valideert de waarde opnieuw, hoewel de build dat al deed.
 * Waarom fail closed (shared) als dat toch mislukt: dan is de bundle gemanipuleerd of kapot, en
 * dan kiezen we de modus die niets op het toestel laat staan.
 */
export function readBuildPolicy(
  raw: unknown = typeof __BINNENZAK_DEVICE_POLICY__ === 'undefined' ? null : __BINNENZAK_DEVICE_POLICY__,
): DevicePolicy {
  let build: DevicePolicy
  try {
    build = parseDeviceConfig(raw === null ? undefined : raw)
  } catch {
    build = { mode: 'shared', idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MINUTES * 60_000, source: 'organisatie-config' }
  }
  // De token-bron komt met #18-20. Wordt die mid-sessie `shared`, dan moet de app meteen wissen;
  // terug naar `personal` mid-sessie kan nooit (resolveDevicePolicy laat shared altijd winnen).
  return resolveDevicePolicy({ build })
}

/**
 * Na het wissen herlaadt de app met deze parameter en toont "Je sessie is beëindigd".
 * - `afgemeld` (`?sessie=beeindigd`): "Afmelden en wissen", in dit of een ander tabblad. Alle
 *   open tabbladen van Gezinsplan zijn gewist.
 * - `tabblad` (`?sessie=tabblad`): alleen dit tabblad (inactiviteit, terug uit de
 *   back/forward-cache). Andere tabbladen wissen zich na hun eigen inactiviteit.
 * Waarom twee waarden: het scherm mag niet meer beloven dan er gebeurd is.
 */
export type SessionEndReason = 'afgemeld' | 'tabblad'
export const SESSION_ENDED_PARAM = 'sessie'
const REASON_VALUES: Record<SessionEndReason, string> = { afgemeld: 'beeindigd', tabblad: 'tabblad' }
export const sessionEndedUrl = (reason: SessionEndReason = 'afgemeld') => `./?${SESSION_ENDED_PARAM}=${REASON_VALUES[reason]}`
export function sessionEndReason(search: string): SessionEndReason | null {
  const value = new URLSearchParams(search).get(SESSION_ENDED_PARAM)
  for (const reason of Object.keys(REASON_VALUES) as SessionEndReason[]) if (REASON_VALUES[reason] === value) return reason
  return null
}
export const isSessionEndedUrl = (search: string) => sessionEndReason(search) !== null

/**
 * Kanaal tussen de tabbladen van deze origin (#13, ADR-0007 §3). Waarom: elk tabblad houdt zijn
 * plan in zijn eigen geheugen, en dat kan wipeOrigin niet wissen. Bij "Afmelden en wissen" zegt
 * dit tabblad de andere dat ze moeten stoppen; die wissen dan zelf hun geheugen en hun
 * sessionStorage. BroadcastChannel blijft binnen de browser en deze origin: geen netwerk, geen
 * CSP-uitzondering, en het bericht bevat geen inhoud.
 * Waarom geen storage-event als terugval: dat vraagt een schrijfactie in localStorage, en in de
 * modus `shared` staat daar niets. Alle browsers die de app ondersteunt, kennen BroadcastChannel.
 */
export const SESSION_CHANNEL = 'binnenzak-sessie'
const MSG_ENDED = 'beeindigd'

/** Het deel van BroadcastChannel dat de app gebruikt; injecteerbaar voor tests. */
export interface SessionChannel {
  onmessage: ((e: MessageEvent) => void) | null
  postMessage(message: unknown): void
  close(): void
}

export function openSessionChannel(): SessionChannel | undefined {
  return safe(() => (typeof BroadcastChannel === 'function' ? new BroadcastChannel(SESSION_CHANNEL) : undefined))
}

/**
 * Een bericht van een ander tabblad is onbetrouwbare invoer (elk script op deze origin kan het
 * sturen): alleen exact `{ type: 'beeindigd' }` telt. Een vals bericht kan hoogstens een sessie
 * beëindigen, wat de veilige kant is; het kan nooit iets tonen of bewaren.
 */
export function isSessionEndedMessage(data: unknown): boolean {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false
  const keys = Object.keys(data)
  return keys.length === 1 && keys[0] === 'type' && (data as { type: unknown }).type === MSG_ENDED
}

function announceSessionEnded(openChannel: () => SessionChannel | undefined) {
  const channel = safe(openChannel)
  if (!channel) return
  try {
    channel.postMessage({ type: MSG_ENDED })
  } catch {
    // Het wissen van dit tabblad mag hier nooit op vastlopen.
  } finally {
    // Berichten die al verstuurd zijn, komen ook na close aan.
    safe(() => channel.close())
  }
}

/**
 * Luistert naar "beëindigd" van een ander tabblad. `onEnded` moet dit tabblad wissen zonder het
 * bericht opnieuw uit te zenden (`announce: false`), anders kaatsen de tabbladen het rond.
 */
export function useSessionEndedBroadcast(
  enabled: boolean,
  onEnded: () => void,
  openChannel: () => SessionChannel | undefined = openSessionChannel,
) {
  const endedRef = useRef(onEnded)
  useEffect(() => {
    endedRef.current = onEnded
  }, [onEnded])
  const openRef = useRef(openChannel)
  useEffect(() => {
    if (!enabled) return
    const channel = safe(openRef.current)
    if (!channel) return
    channel.onmessage = (e) => {
      if (isSessionEndedMessage(e.data)) endedRef.current()
    }
    return () => {
      channel.onmessage = null
      safe(() => channel.close())
    }
  }, [enabled])
}

/** Een browser-API opvragen kan zelf gooien (geblokkeerde cookies, onveilige context). */
function safe<T>(get: () => T): T | undefined {
  try {
    return get() ?? undefined
  } catch {
    return undefined
  }
}

/**
 * Wat er gewist wordt. `withSession`: ook sessionStorage. Bij de start niet: daar komt later de
 * MSAL-cache (#21), die een herlaadbeurt moet overleven; bij afmelden en inactiviteit wel.
 */
export function browserWipeDeps(withSession: boolean): WipeDeps {
  return {
    indexedDB: safe(() => window.indexedDB),
    knownDatabases: IDB_DATABASES,
    localStorage: () => window.localStorage,
    sessionStorage: withSession ? () => window.sessionStorage : undefined,
    caches: safe(() => window.caches),
  }
}

export interface DeviceSession {
  policy: DevicePolicy
  /** Resultaat van het wissen bij de start (alleen in `shared`), of null. */
  startWipe: WipeResult | null
  /** De vorige sessie is net beëindigd (afmelden of inactiviteit). */
  sessionEnded: boolean
  /** Waarom, als `sessionEnded`; bepaalt wat het eindscherm belooft. */
  endReason?: SessionEndReason | null
}

export const DeviceSessionContext = createContext<DeviceSession>({
  policy: readBuildPolicy(),
  startWipe: null,
  sessionEnded: false,
})

export const useDeviceSession = () => useContext(DeviceSessionContext)

/** Waar het plan en de pagina-instellingen staan, volgens de modus. */
export interface DeviceStores {
  /** undefined: de standaard van usePlanStore (IndexedDB). */
  store: LocalStore | undefined
  /** undefined: de standaard van usePlanStore (localStorage, voor de migratie). */
  storage: StorageLike | undefined
  /** Voor de pagina-instellingen (papierformaat, oriëntatie). */
  pageStorage: StorageLike
}

export function storesFor(mode: DevicePolicy['mode']): DeviceStores {
  // Waarom NO_STORAGE en niet localStorage: in `shared` mag er niets blijvend staan, ook geen
  // instellingen, en er is geen migratie uit localStorage (de start wist alle restanten).
  if (mode === 'shared') return { store: createMemoryConnector(), storage: NO_STORAGE, pageStorage: NO_STORAGE }
  return { store: undefined, storage: undefined, pageStorage: getLocalStorage() }
}

/** Eén keer per tabblad: de memory-connector moet de hele sessie dezelfde zijn. */
export function useDeviceStores(): DeviceStores {
  const { policy } = useDeviceSession()
  const [stores] = useState(() => storesFor(policy.mode))
  return stores
}

export interface EndSessionOptions {
  /** Standaard `afgemeld`. */
  reason?: SessionEndReason
  /** De andere tabbladen verwittigen. Standaard alleen bij `afgemeld`. */
  announce?: boolean
  navigate?: (url: string) => void
  openChannel?: () => SessionChannel | undefined
}

/**
 * Alles wissen en herladen naar het scherm "Je sessie is beëindigd".
 * Waarom eerst de andere tabbladen verwittigen: dan verdwijnt hun plan zo snel mogelijk van het
 * scherm, ook als het wissen hier traag is of mislukt.
 * Waarom `location.replace` naar een andere URL: een echte navigatie gooit het geheugen van dit
 * tabblad weg (een hash-wijziging zou dat niet doen), en `replace` laat geen historiekitem achter
 * waar Vorige naar terug kan.
 */
export async function endSharedSession({
  reason = 'afgemeld',
  announce = reason === 'afgemeld',
  navigate = (url) => window.location.replace(url),
  openChannel = openSessionChannel,
}: EndSessionOptions = {}): Promise<WipeResult> {
  if (announce) announceSessionEnded(openChannel)
  const result = await wipeOrigin(browserWipeDeps(true))
  // Ook als niet alles gewist kon worden: het geheugen moet weg. De start van de nieuwe pagina
  // wist opnieuw en meldt het als het dan nog niet lukt.
  navigate(sessionEndedUrl(reason))
  return result
}

/** Activiteit voor de inactiviteitstimer. Bewust geen mousemove: een bewegende muis is geen werk. */
const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'wheel', 'touchstart', 'input'] as const

/**
 * Wissen na inactiviteit, met een waarschuwing vooraf (WCAG 2.2.1).
 * `warningMsLeft` is null zonder waarschuwing, anders de resterende tijd bij het begin ervan.
 */
export function useIdleWipe(enabled: boolean, timeoutMs: number, onExpire: () => void) {
  const [warningMsLeft, setWarningMsLeft] = useState<number | null>(null)
  const timerRef = useRef<IdleTimer | null>(null)
  const expireRef = useRef(onExpire)
  useEffect(() => {
    expireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    if (!enabled) return
    const timer = createIdleTimer({
      timeoutMs,
      now: () => Date.now(),
      onWarn: (ms) => setWarningMsLeft(ms),
      onResume: () => setWarningMsLeft(null),
      onExpire: () => {
        setWarningMsLeft(null)
        expireRef.current()
      },
    })
    timerRef.current = timer
    let handle: ReturnType<typeof setTimeout> | undefined
    // Een korte timeout naar het volgende overgangsmoment (hoogstens 15 s). Waarom niet één
    // setTimeout tot de deadline: zie idleTimer.ts (vertraagde timers op de achtergrond).
    const schedule = () => {
      clearTimeout(handle)
      if (timer.state() === 'expired') return
      handle = setTimeout(tick, Math.max(50, timer.nextCheckInMs()))
    }
    const tick = () => {
      timer.check()
      schedule()
    }
    const onActivity = () => timer.activity()
    const onWake = () => tick()
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, onActivity, { capture: true, passive: true })
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)
    window.addEventListener('pageshow', onWake)
    schedule()
    return () => {
      clearTimeout(handle)
      timer.stop()
      timerRef.current = null
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('pageshow', onWake)
    }
  }, [enabled, timeoutMs])

  const extend = useCallback(() => timerRef.current?.extend(), [])
  return { warningMsLeft, extend }
}

/**
 * Haalt het getoonde plan uit de DOM. Bij `pagehide` aangeroepen, vóór de browser een momentopname
 * voor de back/forward-cache neemt (#76): zonder dit staat het plan na "Vorige" kort op het
 * scherm, vóór `pageshow` het wist en herlaadt. Het wegnavigeren is dan al onderweg; een
 * volgende render voegt niets meer toe.
 */
export function clearRenderedPlan(doc: Document = document) {
  doc.getElementById('root')?.replaceChildren()
}

/**
 * Sluiten en terugkeren in de modus `shared`.
 * - Er staat niets blijvend, dus een gesloten tabblad is al gewist.
 * - Komt de pagina terug uit de back/forward-cache (Vorige na wegnavigeren), dan zit het plan
 *   nog in het geheugen: wissen en herladen, zodat de volgende gebruiker het niet ziet.
 * - Met werk dat niet als bestand bewaard is, vraagt de browser om bevestiging voor het sluiten.
 *   `leaving` zet dat uit voor een navigatie die de app zelf start (afmelden, inactiviteit).
 */
export function useSharedLifecycle(enabled: boolean, hasUnsavedWork: boolean, leaving: { current: boolean }) {
  useEffect(() => {
    if (!enabled) return
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      leaving.current = true
      void wipeOrigin(browserWipeDeps(true)).finally(() => window.location.replace(sessionEndedUrl('tabblad')))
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
  }, [enabled, leaving])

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
