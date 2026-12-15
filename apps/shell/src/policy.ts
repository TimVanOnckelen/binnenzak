/*
 * Toestelmodus en wissen in de shell (#106, ADR-0007, B-01). Een dunne laag over @binnenzak/core,
 * zodat de shell exact dezelfde regel volgt als Gezinsplan: de build bepaalt de modus
 * (config.json, Vite `define`), een licentie kan hem alleen strenger maken, en bij twijfel is het
 * `shared` (fail closed). Er is geen schakelaar en geen URL-parameter.
 */
import {
  LICENSE_SHARED_KEY,
  readBuildPolicy,
  readLicenseShared,
  lopendeWorkerRegistratie,
  wipeOrigin,
  type DeviceMode,
  type DevicePolicy,
  type WipeDeps,
  type WipeResult,
} from '@binnenzak/core'
import { KNOWN_DATABASES } from './apps'

/** Gezet door Vite `define` (vite.config.ts): de gevalideerde config.json, of null. */
declare const __BINNENZAK_DEVICE_POLICY__: unknown

/** Een browser-API opvragen kan zelf gooien (geblokkeerde cookies, onveilige context). */
export function safe<T>(get: () => T): T | undefined {
  try {
    return get() ?? undefined
  } catch {
    return undefined
  }
}

export function readShellPolicy(
  raw: unknown = typeof __BINNENZAK_DEVICE_POLICY__ === 'undefined' ? null : __BINNENZAK_DEVICE_POLICY__,
  licenseShared: boolean = readLicenseShared(safe(() => window.sessionStorage)),
): DevicePolicy {
  return readBuildPolicy(raw, licenseShared)
}

/**
 * De actuele toestelmodus van deze pagina, één bron voor alles wat opslag raakt: de instellingen,
 * de recente lijst, de overdracht naar een app en de weergave (#106, ADR-0007, B-01).
 * Waarom een bron en geen vaste waarde van bij de start: een ander tabblad kan tijdens de sessie
 * `shared` opleggen (#19). Vanaf dat moment mag deze pagina niets meer blijvend schrijven, ook niet
 * in de korte tijd tot het wissen en herladen klaar is.
 * Waarom alleen strenger: niets op deze pagina mag een gedeeld toestel terug `personal` maken;
 * dat kan alleen een nieuwe start met een andere config (ADR-0007: de organisatie beslist).
 */
export interface ModeSource {
  get: () => DeviceMode
  /** Voor useSyncExternalStore: de weergave volgt de modus. */
  subscribe: (listener: () => void) => () => void
}

export interface MutableModeSource extends ModeSource {
  toShared: () => void
}

export function createModeSource(initial: DeviceMode): MutableModeSource {
  // Alles behalve exact 'personal' telt als gedeeld (fail closed), zoals in core.
  let mode: DeviceMode = initial === 'personal' ? 'personal' : 'shared'
  const listeners = new Set<() => void>()
  return {
    // Pijlfuncties: `get` wordt los doorgegeven (createSettingsStore({ mode: source.get })).
    get: () => mode,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    toShared: () => {
      if (mode === 'shared') return
      mode = 'shared'
      for (const l of [...listeners]) l()
    },
  }
}

/**
 * Wat er gewist wordt. `withSession`: ook sessionStorage. Bij de start in `shared` niet (daar komt
 * later de aanmelding, #21, die een herlaadbeurt moet overleven); bij "Alles wissen" wel.
 */
export function shellWipeDeps(withSession: boolean): WipeDeps {
  return {
    indexedDB: safe(() => window.indexedDB),
    knownDatabases: KNOWN_DATABASES,
    localStorage: () => window.localStorage,
    sessionStorage: withSession ? () => window.sessionStorage : undefined,
    caches: safe(() => window.caches),
    // De service worker hoort bij "alles van deze origin" (#108, shell.md §2.5, §7.4).
    serviceWorker: safe(() => navigator.serviceWorker),
    // Eerst een registratie afwachten die in deze pagina nog loopt (review #108): die zou het
    // wissen anders ontglippen.
    wachtOpWorker: lopendeWorkerRegistratie,
  }
}

/**
 * Een ander tabblad meldt dat de licentie `shared` oplegt (#19), terwijl deze pagina `personal`
 * is: wissen zoals escalateToShared in Gezinsplan, daarna herlaadt de shell.
 * Waarom eerst markeren: lukt het wissen maar half, dan start de herladen pagina toch in `shared`
 * en wist ze opnieuw (fail closed). sessionStorage per tabblad: het andere tabblad kan deze
 * markering niet voor ons zetten.
 * Waarom sessionStorage niet wissen: daar staan de markering en later de aanmelding (#21), zoals
 * bij de start in `shared` (shell.md §4.5).
 */
export async function escalateShell(deps: WipeDeps = shellWipeDeps(false)): Promise<WipeResult> {
  try {
    safe(() => window.sessionStorage)?.setItem(LICENSE_SHARED_KEY, '1')
  } catch {
    // Geblokkeerd: na herladen is het tabblad weer `personal` tot de licentie opnieuw `shared` zegt.
    // Het wissen gebeurt hoe dan ook. Zie de restrisico's in de PR.
  }
  try {
    return await wipeOrigin(deps)
  } catch {
    // wipeOrigin vangt zelf alles op; dit is een vangnet.
    return { ok: false, failed: ['indexeddb'] }
  }
}

/**
 * "Alles wissen op dit toestel" (shell.md §2.5, §6): IndexedDB, localStorage, sessionStorage en
 * Cache Storage van de origin.
 * Waarom de markering van de licentie terugzetten: ook sessionStorage wordt gewist, maar legde een
 * licentie in dit tabblad `shared` op, dan moet dat na het wissen zo blijven (zoals
 * endSharedSession in Gezinsplan). De markering is geen inhoud en kan de modus alleen strenger maken.
 */
export async function wipeEverything(deps: WipeDeps = shellWipeDeps(true)): Promise<WipeResult> {
  const session = safe(() => window.sessionStorage)
  const licenseShared = readLicenseShared(session)
  let result: WipeResult
  try {
    result = await wipeOrigin(deps)
  } catch {
    // wipeOrigin vangt zelf alles op; dit is een vangnet.
    result = { ok: false, failed: ['indexeddb'] }
  }
  if (licenseShared) {
    try {
      session?.setItem(LICENSE_SHARED_KEY, '1')
    } catch {
      // Geblokkeerd: na herladen is het tabblad weer `personal` tot de licentie opnieuw `shared` zegt.
    }
  }
  return result
}
