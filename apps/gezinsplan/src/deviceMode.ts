/*
 * De toestelmodus in de app (#13, ADR-0007, B-01).
 *
 * In de modus `shared` blijft er niets blijvend op het toestel: het plan leeft alleen in het
 * geheugen van dit tabblad, en bij de start, bij afmelden en na inactiviteit wordt alles van deze
 * origin gewist. De modus komt van de organisatie (config.json bij de build, later de
 * licentietoken); er is bewust geen schakelaar en geen URL-parameter om hem te wijzigen.
 */
import { createContext, useContext, useState } from 'react'
import { useLicenseSharedEscalation as useUiLicenseSharedEscalation, useSharedLifecycle as useUiSharedLifecycle } from '@binnenzak/ui'
import {
  LICENSE_SHARED_KEY,
  SESSION_CHANNEL,
  isSessionEndedMessage,
  isSharedModeMessage,
  openSessionChannel,
  type SessionChannel,
  browserWipeDeps as coreBrowserWipeDeps,
  clearRenderedPlan,
  endSharedSession as coreEndSharedSession,
  escalateToShared as coreEscalateToShared,
  getSessionStorage,
  ORIGIN_DATABASES,
  readBuildPolicy as readCoreBuildPolicy,
  sessionEndedUrl,
  readLicenseShared as readCoreLicenseShared,
  type DevicePolicy,
  type SessionEndReason,
  type WipeDeps,
  type WipeResult,
} from '@binnenzak/core'
import { createMemoryConnector, type LocalStore } from '@binnenzak/connectors'
import { NO_STORAGE, getLocalStorage } from './usePlanStore'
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

/*
 * De hooks op het sessiekanaal staan sinds #172 in @binnenzak/ui (sessie/useSessionBroadcast.ts).
 * `onEnded` en `onShared` moeten wissen zonder het bericht opnieuw uit te zenden.
 */
export { useSessionEndedBroadcast, useSharedModeBroadcast } from '@binnenzak/ui'

/*
 * Welke databases zeker gewist worden: die van ELKE app op deze origin (ORIGIN_DATABASES uit
 * core), niet alleen die van Gezinsplan. Waarom: in een browser zonder `indexedDB.databases()`
 * (Firefox < 126) wist wipeOrigin alleen wat we opsommen. Met enkel de eigen lijst bleef het
 * versleutelde document van een andere app staan, met de toestelsleutel die het opent (ADR-0007,
 * B-58, reviewbevinding #172). IDB_DATABASES blijft voor de cookieverklaring van deze app.
 */
const WIPE_DATABASES = ORIGIN_DATABASES

/**
 * Wat er gewist wordt: alles van deze origin, met de databases van alle apps als vangnet voor
 * browsers zonder `indexedDB.databases()`. `withSession`: ook sessionStorage. Bij de start niet:
 * daar komt later de MSAL-cache (#21), die een herlaadbeurt moet overleven; bij afmelden en
 * inactiviteit wel. De regel zelf staat sinds #172 in @binnenzak/core.
 */
export function browserWipeDeps(withSession: boolean): WipeDeps {
  return coreBrowserWipeDeps({ knownDatabases: WIPE_DATABASES, withSession })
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
 * sinds #172). Gezinsplan geeft de databases van alle apps mee, zodat ook een browser zonder
 * `indexedDB.databases()` elk plan, elke sleutel en de recente lijst wist.
 */
export const endSharedSession = (options: EndSessionOptions = {}): Promise<WipeResult> =>
  coreEndSharedSession({ ...options, knownDatabases: WIPE_DATABASES })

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
  coreEscalateToShared({ ...options, knownDatabases: WIPE_DATABASES })

/**
 * Volgt de modus uit de licentietoken (#19, ADR-0007): zie @binnenzak/ui (sinds #172). Legt de
 * token `shared` op, of meldt een ander tabblad dat, dan wist dit tabblad meteen alles (met de
 * databases van alle apps) en herlaadt het in `shared`.
 */
export function useLicenseSharedEscalation(
  policy: DevicePolicy,
  tokenMode: 'personal' | 'shared' | null,
  options: { escalate?: (options: EscalateOptions) => Promise<unknown>; openChannel?: () => SessionChannel | undefined } = {},
): boolean {
  return useUiLicenseSharedEscalation(policy, tokenMode, { escalate: escalateToShared, ...options, knownDatabases: WIPE_DATABASES })
}

/**
 * Wissen na inactiviteit, met een waarschuwing vooraf (WCAG 2.2.1), elk tabblad apart (B-46):
 * sinds #172 in @binnenzak/ui.
 */
export { useIdleWipe } from '@binnenzak/ui'

// Sinds #172 in @binnenzak/core (deviceSession.ts).
export { clearRenderedPlan }

/**
 * Sluiten en terugkeren in de modus `shared` (bfcache, beforeunload): sinds #172 in
 * @binnenzak/ui. Gezinsplan geeft de databases van alle apps mee voor het wissen.
 */
export function useSharedLifecycle(enabled: boolean, hasUnsavedWork: boolean, leaving: { current: boolean }) {
  useUiSharedLifecycle({ enabled, hasUnsavedWork, leaving, knownDatabases: WIPE_DATABASES })
}
