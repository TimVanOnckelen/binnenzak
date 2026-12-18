/*
 * De toestelmodus in Signaleringsplan (#177, ADR-0007, B-01).
 *
 * Geen eigen regels en geen eigen wiscode: de modus komt uit core (readBuildPolicy, zoals
 * Gezinsplan en de shell), het wissen uit core met ORIGIN_DATABASES, en de hooks uit @binnenzak/ui.
 * Waarom ORIGIN_DATABASES en niet alleen de databases van deze app: in een browser zonder
 * `indexedDB.databases()` wist wipeOrigin alleen wat we opsommen. Met enkel de eigen lijst bleef
 * het plan van een andere app staan, met de sleutel die het opent (B-58).
 * Er is bewust geen schakelaar en geen URL-parameter om de modus te wijzigen.
 */
import {
  ORIGIN_DATABASES,
  browserWipeDeps,
  escalateToShared,
  getSessionStorage,
  readBuildPolicy as readCoreBuildPolicy,
  readLicenseShared,
  wipeOrigin,
  type DevicePolicy,
  type EscalateOptions,
  type WipeDeps,
  type WipeResult,
} from '@binnenzak/core'
import { GRATIS, announceWiped, licenseDeviceMode, useLicenseSharedEscalation, useSharedLifecycle, type AppLicense } from '@binnenzak/ui'

/** Gezet door Vite `define` (vite.config.ts): de gevalideerde config.json, of null. */
declare const __BINNENZAK_DEVICE_POLICY__: unknown

export const WIPE_DATABASES = ORIGIN_DATABASES

/**
 * De policy van deze build. Een licentietoken die in dit tabblad eerder `shared` oplegde
 * (sessionStorage, zie core) maakt ze alleen strenger, nooit soepeler.
 */
export function readBuildPolicy(
  raw: unknown = typeof __BINNENZAK_DEVICE_POLICY__ === 'undefined' ? null : __BINNENZAK_DEVICE_POLICY__,
  licenseShared: boolean = readLicenseShared(getSessionStorage()),
): DevicePolicy {
  return readCoreBuildPolicy(raw, licenseShared)
}

/**
 * In `shared` eerst alle restanten van deze origin wissen, zonder ze te lezen, en pas daarna
 * renderen, zoals Gezinsplan en de shell. sessionStorage blijft (later de aanmelding, #21).
 */
export async function startWipe(policy: DevicePolicy, wipe: typeof wipeOrigin = wipeOrigin): Promise<WipeResult | null> {
  if (policy.mode !== 'shared') return null
  try {
    return await wipe(browserWipeDeps({ knownDatabases: WIPE_DATABASES, withSession: false }))
  } catch {
    // wipeOrigin vangt zelf alles op; dit is een vangnet. De app start dan toch, in het geheugen.
    return { ok: false, failed: ['indexeddb'] }
  }
}

/**
 * De sessiehooks van @binnenzak/ui met de databases van alle apps:
 * - in `shared`: wissen bij terugkeren uit de back/forward-cache en een vraag vóór het sluiten
 *   met werk dat niet als bestand bewaard is;
 * - in `personal`: legt een ander tabblad `shared` op (#19), dan wist dit tabblad meteen alles en
 *   herlaadt het. Geeft dan `true`: de app toont en bewaart het plan niet meer.
 * - legt de licentietoken `shared` op (#187, ADR-0007, spec licentietoken §9), dan hetzelfde,
 *   meteen en niet pas bij de volgende start. Waarom de modus uit de token hier moet komen: bleef het
 *   null, dan negeerde het Signaleringsplan een token die `shared` oplegt, en bleef een plan op een
 *   toestel staan dat de organisatie als gedeeld instelde. Zonder aanmelding (`gratis`) is het null.
 */
export function useDeviceSession(policy: DevicePolicy, hasUnsavedWork: boolean, leaving: { current: boolean }, license: AppLicense = GRATIS): boolean {
  useSharedLifecycle({ enabled: policy.mode === 'shared', hasUnsavedWork, leaving, knownDatabases: WIPE_DATABASES, wipe: wipeAndAnnounce })
  return useLicenseSharedEscalation(policy, licenseDeviceMode(license), { knownDatabases: WIPE_DATABASES, escalate: escalateAndAnnounce })
}

/*
 * Waarom het wissen hier eerst `binnenzak:gewist` stuurt (announceWiped, #187), zoals "Alles
 * wissen" in Gezinsplan: anders kon een licentievernieuwing die nog liep de token (met pseudonieme
 * sub/tid) na het wissen opnieuw in localStorage zetten. Na het event wist de licentiesessie haar
 * cache en bewaart ze alleen nog in het geheugen (ADR-0001, ADR-0007). Vóór het wissen, niet erna:
 * zo is er geen moment waarop de sessie nog naar localStorage schrijft.
 */
export function wipeAndAnnounce(deps: WipeDeps, wipe: typeof wipeOrigin = wipeOrigin): Promise<WipeResult> {
  announceWiped()
  return wipe(deps)
}

export function escalateAndAnnounce(
  options: Omit<EscalateOptions, 'knownDatabases'>,
  escalate: typeof escalateToShared = escalateToShared,
): Promise<WipeResult> {
  announceWiped()
  return escalate({ ...options, knownDatabases: WIPE_DATABASES })
}
