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
  wipeOrigin,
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
