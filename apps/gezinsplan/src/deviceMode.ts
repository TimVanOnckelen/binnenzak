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
  LICENSE_SHARED_KEY,
  SESSION_CHANNEL,
  isSessionEndedMessage,
  isSharedModeMessage,
  openSessionChannel,
  watchIdle,
  type SessionChannel,
  browserWipeDeps as coreBrowserWipeDeps,
  clearRenderedPlan,
  endSharedSession as coreEndSharedSession,
  escalateToShared as coreEscalateToShared,
  getSessionStorage,
  readBuildPolicy as readCoreBuildPolicy,
  sessionEndedUrl,
  readLicenseShared as readCoreLicenseShared,
  needsSharedEscalation,
  wipeOrigin,
  type DevicePolicy,
  type IdleWatch,
  type SessionEndReason,
  type WipeDeps,
  type WipeResult,
} from '@binnenzak/core'
import { createMemoryConnector, type LocalStore } from '@binnenzak/connectors'
import { IDB_DATABASES, NO_STORAGE, getLocalStorage } from './usePlanStore'
import type { StorageLike } from './format/storageMigration'

/** Gezet door Vite `define` (vite.config.ts): de gevalideerde config.json, of null. */
declare const __BINNENZAK_DEVICE_POLICY__: unknown

/*
 * sessionStorage-sleutel `binnenzak_device_shared`: een licentietoken legde in dit tabblad de modus
 * `shared` op (#19). Waarom sessionStorage: de build zegt `personal`, en na het wissen en herladen
 * moet het tabblad toch `shared` blijven, ook voor de nieuwe token er is. localStorage kan niet (in
 * `shared` staat daar niets), een URL-parameter mag niet (iedereen kan die aanpassen of weglaten).
 * De waarde is geen inhoud en kan de modus alleen strenger maken. De sleutel en de lezer staan
 * sinds #106 in @binnenzak/core, gedeeld met de shell.
 */
export { LICENSE_SHARED_KEY }

/** Legde een token in dit tabblad `shared` op? Elke aanwezige waarde telt (fail closed). */
export function readLicenseShared(storage: Pick<Storage, 'getItem'> | undefined = getSessionStorage()): boolean {
  return readCoreLicenseShared(storage)
}

/**
 * De policy van deze build (regel in @binnenzak/core, gedeeld met de shell, #106).
 * `licenseShared`: een licentietoken legde in dit tabblad eerder `shared` op (#19).
 */
export function readBuildPolicy(
  raw: unknown = typeof __BINNENZAK_DEVICE_POLICY__ === 'undefined' ? null : __BINNENZAK_DEVICE_POLICY__,
  licenseShared: boolean = readLicenseShared(),
): DevicePolicy {
  return readCoreBuildPolicy(raw, licenseShared)
}

// De regel voor een token die `shared` oplegt staat sinds #107 in core, gedeeld met de shell.
export { needsSharedEscalation, policyWithLicense } from '@binnenzak/core'

/*
 * De reden van het einde van een sessie en de URL van het eindscherm staan sinds #172 in
 * @binnenzak/core (deviceSession.ts), zodat elke app dezelfde parameter en dezelfde belofte
 * gebruikt. Zie daar waarom er meer dan één reden is.
 */
export { SESSION_ENDED_PARAM, isSessionEndedUrl, sessionEndReason, type SessionEndReason } from '@binnenzak/core'
export { sessionEndedUrl }

/*
 * Het kanaal tussen de tabbladen van deze origin (#13, ADR-0007 §3) staat sinds #106 in
 * @binnenzak/core (sessionChannel.ts), gedeeld met de shell. Waarom gedeeld: de shell staat op
 * dezelfde origin en moet een escalatie naar `shared` of een afmelding in dit tabblad ook horen,
 * met exact dezelfde parser. Waarom het kanaal nog steeds nodig is: elk tabblad houdt zijn plan in
 * zijn eigen geheugen, en dat kan wipeOrigin niet wissen. Activiteit gaat er nooit over (B-46).
 */
export { SESSION_CHANNEL, isSessionEndedMessage, isSharedModeMessage, openSessionChannel, type SessionChannel }

/** Een browser-API opvragen kan zelf gooien (geblokkeerde cookies, onveilige context). */
function safe<T>(get: () => T): T | undefined {
  try {
    return get() ?? undefined
  } catch {
    return undefined
  }
}

/** Luistert op het sessiekanaal naar één soort bericht. */
function useChannelMessage(
  enabled: boolean,
  matches: (data: unknown) => boolean,
  onMessage: () => void,
  openChannel: () => SessionChannel | undefined,
) {
  const handlerRef = useRef(onMessage)
  useEffect(() => {
    handlerRef.current = onMessage
  }, [onMessage])
  const openRef = useRef(openChannel)
  const matchRef = useRef(matches)
  useEffect(() => {
    if (!enabled) return
    const channel = safe(openRef.current)
    if (!channel) return
    channel.onmessage = (e) => {
      if (matchRef.current(e.data)) handlerRef.current()
    }
    return () => {
      channel.onmessage = null
      safe(() => channel.close())
    }
  }, [enabled])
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
  useChannelMessage(enabled, isSessionEndedMessage, onEnded, openChannel)
}

/**
 * Luistert in de modus `personal` naar "de licentie legde `shared` op" van een ander tabblad.
 * Waarom: dit tabblad houdt anders zijn plan in IndexedDB en zou het na het wissen door het
 * andere tabblad opnieuw bewaren. `onShared` moet zonder opnieuw uit te zenden wissen.
 */
export function useSharedModeBroadcast(
  enabled: boolean,
  onShared: () => void,
  openChannel: () => SessionChannel | undefined = openSessionChannel,
) {
  useChannelMessage(enabled, isSharedModeMessage, onShared, openChannel)
}

/**
 * Wat er gewist wordt: alles van deze origin, met de databases van Gezinsplan als vangnet voor
 * browsers zonder `indexedDB.databases()`. `withSession`: ook sessionStorage. Bij de start niet:
 * daar komt later de MSAL-cache (#21), die een herlaadbeurt moet overleven; bij afmelden en
 * inactiviteit wel. De regel zelf staat sinds #172 in @binnenzak/core.
 */
export function browserWipeDeps(withSession: boolean): WipeDeps {
  return coreBrowserWipeDeps({ knownDatabases: IDB_DATABASES, withSession })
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
 * Alles wissen en herladen naar het scherm "Je sessie is beëindigd" (regel in @binnenzak/core
 * sinds #172). Gezinsplan geeft zijn databases mee, zodat ook een browser zonder
 * `indexedDB.databases()` het plan, de sleutel en de recente lijst wist.
 */
export const endSharedSession = (options: EndSessionOptions = {}): Promise<WipeResult> =>
  coreEndSharedSession({ ...options, knownDatabases: IDB_DATABASES })

export interface EscalateOptions {
  /** De andere tabbladen verwittigen. Niet als het bericht van een ander tabblad kwam. */
  announce?: boolean
  navigate?: (url: string) => void
  openChannel?: () => SessionChannel | undefined
}

/**
 * De licentie legt `shared` op terwijl dit tabblad `personal` is (#19): alles wissen en herladen
 * in `shared` (regel in @binnenzak/core sinds #172, zie daar waarom eerst markeren).
 */
export const escalateToShared = (options: EscalateOptions = {}): Promise<WipeResult> =>
  coreEscalateToShared({ ...options, knownDatabases: IDB_DATABASES })

/**
 * Volgt de modus uit de licentietoken (#19, ADR-0007). Legt de token `shared` op terwijl dit
 * tabblad `personal` is, of meldt een ander tabblad dat, dan wist dit tabblad meteen alles en
 * herlaadt het in `shared`. Geeft `true` terug zodra dat bezig is: de app toont dan het plan
 * niet meer (en bewaart het dus ook niet opnieuw).
 * Waarom niet wachten op de volgende start, zoals bij de licentiestate: een strengere state
 * mag de gebruiker niet midden in het werk buitensluiten, maar een strengere modus gaat over
 * wat er op het toestel blijft staan, en daar telt elke minuut.
 */
export function useLicenseSharedEscalation(
  policy: DevicePolicy,
  tokenMode: 'personal' | 'shared' | null,
  {
    escalate = escalateToShared,
    openChannel = openSessionChannel,
  }: { escalate?: (options: EscalateOptions) => Promise<unknown>; openChannel?: () => SessionChannel | undefined } = {},
): boolean {
  const byToken = needsSharedEscalation(policy, tokenMode)
  const [byOtherTab, setByOtherTab] = useState(false)
  // Eén keer per pagina, ook als React het effect twee keer draait (StrictMode).
  const begun = useRef(false)
  const escalateRef = useRef(escalate)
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

/**
 * Wissen na inactiviteit, met een waarschuwing vooraf (WCAG 2.2.1).
 * `warningMsLeft` is null zonder waarschuwing, anders de resterende tijd bij het begin ervan.
 * Elk tabblad apart (B-46): activiteit en "Ik werk verder" gelden alleen voor dit tabblad en worden
 * bewust niet gedeeld. Waarom: anders blijft een vergeten tabblad van een vorige gebruiker open
 * zolang iemand anders in een ander tabblad werkt (ADR-0007, B-01). Wie in twee tabbladen werkt,
 * krijgt in het stille tabblad een waarschuwing en kan daar 'Ik werk verder' kiezen.
 * De bedrading (events, controles) staat sinds #106 in @binnenzak/core (watchIdle), gedeeld met de shell.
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

// Sinds #172 in @binnenzak/core (deviceSession.ts).
export { clearRenderedPlan }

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
