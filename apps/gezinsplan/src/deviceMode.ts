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
 * sessionStorage-sleutel: een licentietoken legde in dit tabblad de modus `shared` op (#19).
 * Waarom sessionStorage: de build zegt `personal`, en na het wissen en herladen moet het tabblad
 * toch `shared` blijven, ook voor de nieuwe token er is. localStorage kan niet (in `shared` staat
 * daar niets), een URL-parameter mag niet (iedereen kan die aanpassen of weglaten). De waarde is
 * geen inhoud en kan de modus alleen strenger maken: wie ze zelf zet, wist hoogstens zijn eigen
 * lokale plannen.
 */
export const LICENSE_SHARED_KEY = 'binnenzak_device_shared'

const sessionStore = () => safe(() => window.sessionStorage)

/** Legde een token in dit tabblad `shared` op? Elke aanwezige waarde telt (fail closed). */
export function readLicenseShared(storage: Pick<Storage, 'getItem'> | undefined = sessionStore()): boolean {
  try {
    return storage?.getItem(LICENSE_SHARED_KEY) != null
  } catch {
    return false
  }
}

function markLicenseShared(storage: Pick<Storage, 'setItem'> | undefined = sessionStore()) {
  try {
    storage?.setItem(LICENSE_SHARED_KEY, '1')
  } catch {
    // Geblokkeerd: dan wist de app toch, maar na het herladen is het tabblad weer `personal` tot
    // de token opnieuw `shared` zegt (en de app opnieuw wist). Zie de restrisico's in de PR.
  }
}

/**
 * De policy van deze build. Valideert de waarde opnieuw, hoewel de build dat al deed.
 * Waarom fail closed (shared) als dat toch mislukt: dan is de bundle gemanipuleerd of kapot, en
 * dan kiezen we de modus die niets op het toestel laat staan.
 * `licenseShared`: een licentietoken legde in dit tabblad eerder `shared` op (#19).
 */
export function readBuildPolicy(
  raw: unknown = typeof __BINNENZAK_DEVICE_POLICY__ === 'undefined' ? null : __BINNENZAK_DEVICE_POLICY__,
  licenseShared: boolean = readLicenseShared(),
): DevicePolicy {
  let build: DevicePolicy
  try {
    build = parseDeviceConfig(raw === null ? undefined : raw)
  } catch {
    build = { mode: 'shared', idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MINUTES * 60_000, source: 'organisatie-config' }
  }
  // Terug naar `personal` kan nooit: resolveDevicePolicy laat shared altijd winnen.
  return resolveDevicePolicy({ build, token: licenseShared ? { deviceMode: 'shared' } : undefined })
}

/**
 * De policy met de modus uit de licentietoken erbij (#19, spec licentietoken §9). Via
 * resolveDevicePolicy, zodat een token de modus alleen strenger kan maken, nooit losser.
 */
export function policyWithLicense(policy: DevicePolicy, tokenMode: 'personal' | 'shared' | null): DevicePolicy {
  return resolveDevicePolicy({ build: policy, token: tokenMode === null ? undefined : { deviceMode: tokenMode } })
}

/**
 * Moet dit tabblad nu naar `shared` en dus meteen wissen? Alleen als de huidige sessie nog
 * `personal` is en de token `shared` oplegt (ADR-0007).
 */
export const needsSharedEscalation = (policy: DevicePolicy, tokenMode: 'personal' | 'shared' | null) =>
  policy.mode !== 'shared' && policyWithLicense(policy, tokenMode).mode === 'shared'

/**
 * Na het wissen herlaadt de app met deze parameter en toont "Je sessie is beëindigd".
 * - `afgemeld` (`?sessie=beeindigd`): "Afmelden en wissen", in dit of een ander tabblad. Alle
 *   open tabbladen van Gezinsplan zijn gewist.
 * - `tabblad` (`?sessie=tabblad`): alleen dit tabblad (inactiviteit, terug uit de
 *   back/forward-cache). Activiteit wordt gedeeld tussen de tabbladen (zie `useIdleWipe`): een
 *   tabblad wist zich pas als er in geen enkel tabblad meer activiteit was.
 * - `gedeeld` (`?sessie=gedeeld`): de licentie legde de modus `shared` op terwijl dit tabblad
 *   `personal` was (#19). Wat op het toestel stond, is gewist, ook in de andere tabbladen.
 * Waarom twee waarden: het scherm mag niet meer beloven dan er gebeurd is.
 */
export type SessionEndReason = 'afgemeld' | 'tabblad' | 'gedeeld'
export const SESSION_ENDED_PARAM = 'sessie'
const REASON_VALUES: Record<SessionEndReason, string> = { afgemeld: 'beeindigd', tabblad: 'tabblad', gedeeld: 'gedeeld' }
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
/** Een ander tabblad werd door de licentie `shared`: tabbladen in `personal` moeten ook wissen (#19). */
const MSG_SHARED = 'gedeeld'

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
function isExactMessage(data: unknown, type: string): boolean {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false
  const keys = Object.keys(data)
  return keys.length === 1 && keys[0] === 'type' && (data as { type: unknown }).type === type
}

export const isSessionEndedMessage = (data: unknown) => isExactMessage(data, MSG_ENDED)

/**
 * Idem voor "de licentie legde `shared` op". Een vals bericht kan hoogstens dit tabblad naar
 * `shared` zetten en de lokale opslag wissen: de veilige kant voor de privacy. Een script op deze
 * origin kan dat ook rechtstreeks; de CSP laat geen scripts van elders toe.
 */
export const isSharedModeMessage = (data: unknown) => isExactMessage(data, MSG_SHARED)

function postToOtherTabs(openChannel: () => SessionChannel | undefined, type: string) {
  const channel = safe(openChannel)
  if (!channel) return
  try {
    channel.postMessage({ type })
  } catch {
    // Het wissen van dit tabblad mag hier nooit op vastlopen.
  } finally {
    // Berichten die al verstuurd zijn, komen ook na close aan.
    safe(() => channel.close())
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
  if (announce) postToOtherTabs(openChannel, MSG_ENDED)
  // Waarom de markering van de licentie bewaren: ook sessionStorage wordt gewist, maar dit
  // tabblad moet `shared` blijven, anders toont het geen eindscherm en bewaart het weer lokaal.
  const licenseShared = readLicenseShared()
  const result = await wipeOrigin(browserWipeDeps(true))
  if (licenseShared) markLicenseShared()
  // Ook als niet alles gewist kon worden: het geheugen moet weg. De start van de nieuwe pagina
  // wist opnieuw en meldt het als het dan nog niet lukt.
  navigate(sessionEndedUrl(reason))
  return result
}

export interface EscalateOptions {
  /** De andere tabbladen verwittigen. Niet als het bericht van een ander tabblad kwam. */
  announce?: boolean
  navigate?: (url: string) => void
  openChannel?: () => SessionChannel | undefined
}

/**
 * De licentie legt `shared` op terwijl dit tabblad `personal` is (#19, ADR-0007, spec licentietoken
 * §9): meteen alles van deze origin wissen en herladen in de modus `shared`.
 * Waarom eerst markeren: lukt het wissen maar half, dan start de herladen pagina toch in `shared`
 * en wist ze opnieuw (fail closed).
 * Waarom sessionStorage niet wissen: daar staan de markering en later de aanmelding (#21); zonder
 * die aanmelding zou de nieuwe token pas na opnieuw aanmelden komen.
 * Waarom herladen en niet ter plekke omschakelen: de opslag (IndexedDB) is bij de start gekozen;
 * alleen een nieuwe pagina gebruikt gegarandeerd nergens nog de blijvende opslag.
 */
export async function escalateToShared({
  announce = true,
  navigate = (url) => window.location.replace(url),
  openChannel = openSessionChannel,
}: EscalateOptions = {}): Promise<WipeResult> {
  markLicenseShared()
  if (announce) postToOtherTabs(openChannel, MSG_SHARED)
  const result = await wipeOrigin(browserWipeDeps(false))
  navigate(sessionEndedUrl('gedeeld'))
  return result
}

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
 * Kanaal waarmee de tabbladen van deze origin hun activiteit delen (#76, randgeval 6). Aparte
 * naam: de sessieberichten hierboven blijven exact `{ type }`. Het bericht bevat alleen een soort
 * en een tijdstip, nooit inhoud; BroadcastChannel blijft binnen de browser en deze origin.
 */
export const ACTIVITY_CHANNEL = 'binnenzak-activiteit'
const MSG_ACTIVITY = 'activiteit'
/** "Ik werk verder" in een tabblad: de andere tabbladen in waarschuwing verlengen ook. */
const MSG_EXTENDED = 'verlengd'
/** Hoogstens één activiteitsbericht per zoveel ms: toetsen en scrollen zouden anders overspoelen. */
export const ACTIVITY_SHARE_INTERVAL_MS = 5_000
/** Een bericht dat ouder (of verder in de toekomst) is dan dit, negeren we. */
const ACTIVITY_MAX_SKEW_MS = 60_000

export function openActivityChannel(): SessionChannel | undefined {
  return safe(() => (typeof BroadcastChannel === 'function' ? new BroadcastChannel(ACTIVITY_CHANNEL) : undefined))
}

/**
 * Een activiteitsbericht van een ander tabblad is onbetrouwbare invoer: exact `{ type, at }` met
 * een bekend type en een tijdstip dichtbij nu. Anders negeren we het.
 */
export function parseActivityMessage(data: unknown, now: number): 'activiteit' | 'verlengd' | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
  const keys = Object.keys(data).sort()
  if (keys.length !== 2 || keys[0] !== 'at' || keys[1] !== 'type') return null
  const { type, at } = data as { type: unknown; at: unknown }
  if (typeof at !== 'number' || !Number.isFinite(at) || Math.abs(now - at) > ACTIVITY_MAX_SKEW_MS) return null
  return type === MSG_ACTIVITY || type === MSG_EXTENDED ? type : null
}

/** Activiteit voor de inactiviteitstimer. Bewust geen mousemove: een bewegende muis is geen werk. */
const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'wheel', 'touchstart', 'input'] as const

/**
 * Wissen na inactiviteit, met een waarschuwing vooraf (WCAG 2.2.1).
 * `warningMsLeft` is null zonder waarschuwing, anders de resterende tijd bij het begin ervan.
 * Activiteit (en "Ik werk verder") wordt gedeeld met de andere tabbladen van deze origin, alleen
 * als tijdstip: wie in één tabblad werkt, houdt de andere niet laten wissen onder zijn handen. Een
 * ontvangen bericht verlengt nooit tijdens een waarschuwing, behalve "verlengd" (een bewuste keuze).
 */
export function useIdleWipe(
  enabled: boolean,
  timeoutMs: number,
  onExpire: () => void,
  openChannel: () => SessionChannel | undefined = openActivityChannel,
) {
  const [warningMsLeft, setWarningMsLeft] = useState<number | null>(null)
  const timerRef = useRef<IdleTimer | null>(null)
  const shareExtendRef = useRef<(() => void) | null>(null)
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
    const channel = safe(openChannel)
    const post = (type: string) => {
      if (!channel) return
      try {
        channel.postMessage({ type, at: Date.now() })
      } catch {
        // Delen mag het wissen van dit tabblad nooit raken.
      }
    }
    let lastShared = -Infinity
    const onActivity = () => {
      timer.activity()
      // Alleen echte activiteit delen: tijdens een waarschuwing telt ze ook lokaal niet.
      const t = Date.now()
      if (timer.state() === 'active' && t - lastShared >= ACTIVITY_SHARE_INTERVAL_MS) {
        lastShared = t
        post(MSG_ACTIVITY)
      }
    }
    if (channel) {
      channel.onmessage = (e) => {
        const kind = parseActivityMessage(e.data, Date.now())
        if (kind === MSG_ACTIVITY) timer.activity()
        else if (kind === MSG_EXTENDED) timer.extend()
      }
    }
    // Eigen "verlengen" ook delen: ref zodat `extend` (buiten dit effect) erbij kan.
    shareExtendRef.current = () => post(MSG_EXTENDED)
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
      shareExtendRef.current = null
      if (channel) {
        channel.onmessage = null
        safe(() => channel.close())
      }
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, onActivity, { capture: true })
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('pageshow', onWake)
    }
  }, [enabled, timeoutMs, openChannel])

  const extend = useCallback(() => {
    timerRef.current?.extend()
    shareExtendRef.current?.()
  }, [])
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
