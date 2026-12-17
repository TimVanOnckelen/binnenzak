/*
 * Een sessie op een gedeeld toestel beëindigen (#13, #19, ADR-0007, B-01; #172 verhuisd uit
 * Gezinsplan, deviceMode.ts).
 *
 * Zonder React en zonder connectors: de hooks staan in @binnenzak/ui, de keuze van de opslag in
 * de app. Wat er gewist wordt, geeft de app mee (`knownDatabases`): zo kent deze module geen
 * databasenaam van een app.
 */
import { LICENSE_SHARED_KEY, readLicenseShared } from './devicePolicy'
import { SESSION_MSG_ENDED, SESSION_MSG_SHARED, openSessionChannel, postSessionMessage, type SessionChannel } from './sessionChannel'
import { getSessionStorage } from './storage'
import { wipeOrigin, type WipeDeps, type WipeResult } from './wipe'

/**
 * Na het wissen herlaadt de app met deze parameter en toont "Je sessie is beëindigd".
 * - `afgemeld` (`?sessie=beeindigd`): "Afmelden en wissen", in dit of een ander tabblad. Alle
 *   open tabbladen van de app zijn gewist.
 * - `tabblad` (`?sessie=tabblad`): alleen dit tabblad (inactiviteit, terug uit de
 *   back/forward-cache). Andere tabbladen wissen zich na hun eigen inactiviteit.
 * - `gedeeld` (`?sessie=gedeeld`): de licentie legde de modus `shared` op terwijl dit tabblad
 *   `personal` was (#19). Wat op het toestel stond, is gewist, ook in de andere tabbladen.
 * Waarom meer dan één waarde: het scherm mag niet meer beloven dan er gebeurd is.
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

/** Een browser-API opvragen kan zelf gooien (geblokkeerde cookies, onveilige context). */
function safe<T>(get: () => T): T | undefined {
  try {
    return get() ?? undefined
  } catch {
    return undefined
  }
}

/**
 * Markeert dat de licentie in dit tabblad `shared` oplegde (#19). De waarde is geen inhoud en kan
 * de modus alleen strenger maken.
 */
export function markLicenseShared(storage: Pick<Storage, 'setItem'> | undefined = getSessionStorage()) {
  try {
    storage?.setItem(LICENSE_SHARED_KEY, '1')
  } catch {
    // Geblokkeerd: dan wist de app toch, maar na het herladen is het tabblad weer `personal` tot
    // de token opnieuw `shared` zegt (en de app opnieuw wist). Zie de restrisico's in de PR van #19.
  }
}

export interface BrowserWipeOptions {
  /**
   * De IndexedDB-databases van de app. Waarom nodig: browsers zonder `indexedDB.databases()`
   * wissen enkel wat we kennen.
   */
  knownDatabases: readonly string[]
  /**
   * Ook sessionStorage. Bij de start niet: daar komt later de MSAL-cache (#21), die een
   * herlaadbeurt moet overleven; bij afmelden en inactiviteit wel.
   */
  withSession: boolean
}

/** Wat er in de browser gewist wordt. */
export function browserWipeDeps({ knownDatabases, withSession }: BrowserWipeOptions): WipeDeps {
  return {
    indexedDB: safe(() => window.indexedDB),
    knownDatabases: [...knownDatabases],
    localStorage: () => window.localStorage,
    sessionStorage: withSession ? () => window.sessionStorage : undefined,
    caches: safe(() => window.caches),
  }
}

export interface EndSessionOptions {
  /** De IndexedDB-databases van de app (zie BrowserWipeOptions). */
  knownDatabases: readonly string[]
  /** Standaard `afgemeld`. */
  reason?: SessionEndReason
  /** De andere tabbladen verwittigen. Standaard alleen bij `afgemeld`. */
  announce?: boolean
  navigate?: (url: string) => void
  openChannel?: () => SessionChannel | undefined
  /** Injecteerbaar voor tests; standaard wipeOrigin. */
  wipe?: (deps: WipeDeps) => Promise<WipeResult>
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
  knownDatabases,
  reason = 'afgemeld',
  announce = reason === 'afgemeld',
  navigate = (url) => window.location.replace(url),
  openChannel = openSessionChannel,
  wipe = wipeOrigin,
}: EndSessionOptions): Promise<WipeResult> {
  if (announce) postSessionMessage(SESSION_MSG_ENDED, openChannel)
  // Waarom de markering van de licentie bewaren: ook sessionStorage wordt gewist, maar dit
  // tabblad moet `shared` blijven, anders toont het geen eindscherm en bewaart het weer lokaal.
  const licenseShared = readLicenseShared(getSessionStorage())
  const result = await wipe(browserWipeDeps({ knownDatabases, withSession: true }))
  if (licenseShared) markLicenseShared()
  // Ook als niet alles gewist kon worden: het geheugen moet weg. De start van de nieuwe pagina
  // wist opnieuw en meldt het als het dan nog niet lukt.
  navigate(sessionEndedUrl(reason))
  return result
}

export interface EscalateOptions {
  /** De IndexedDB-databases van de app (zie BrowserWipeOptions). */
  knownDatabases: readonly string[]
  /** De andere tabbladen verwittigen. Niet als het bericht van een ander tabblad kwam. */
  announce?: boolean
  navigate?: (url: string) => void
  openChannel?: () => SessionChannel | undefined
  /** Injecteerbaar voor tests; standaard wipeOrigin. */
  wipe?: (deps: WipeDeps) => Promise<WipeResult>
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
  knownDatabases,
  announce = true,
  navigate = (url) => window.location.replace(url),
  openChannel = openSessionChannel,
  wipe = wipeOrigin,
}: EscalateOptions): Promise<WipeResult> {
  markLicenseShared()
  if (announce) postSessionMessage(SESSION_MSG_SHARED, openChannel)
  const result = await wipe(browserWipeDeps({ knownDatabases, withSession: false }))
  navigate(sessionEndedUrl('gedeeld'))
  return result
}

/**
 * Haalt het getoonde document uit de DOM. Bij `pagehide` aangeroepen, vóór de browser een
 * momentopname voor de back/forward-cache neemt (#76): zonder dit staat het plan na "Vorige" kort
 * op het scherm, vóór `pageshow` het wist en herlaadt. Het wegnavigeren is dan al onderweg; een
 * volgende render voegt niets meer toe.
 */
export function clearRenderedPlan(doc: Document = document) {
  doc.getElementById('root')?.replaceChildren()
}
