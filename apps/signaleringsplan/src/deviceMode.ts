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
  endSharedSession,
  getSessionStorage,
  markFlag,
  readBuildPolicy as readCoreBuildPolicy,
  readLicenseShared,
  sessionEndReason,
  wipeOrigin,
  type DevicePolicy,
  type EndSessionOptions,
  type SessionEndReason,
  type WipeDeps,
  type WipeResult,
} from '@binnenzak/core'
import type { AppKeyring } from '@binnenzak/connectors'
import { useLicenseSharedEscalation, useSharedLifecycle } from '@binnenzak/ui'
import { PASSKEY_OFF_FLAG } from './storage'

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
 * Een licentie of `apps`-claim leest deze app nog niet (shell.md §4, buiten #177): tokenMode null.
 */
export function useDeviceSession(policy: DevicePolicy, hasUnsavedWork: boolean, leaving: { current: boolean }): boolean {
  useSharedLifecycle({ enabled: policy.mode === 'shared', hasUnsavedWork, leaving, knownDatabases: WIPE_DATABASES })
  return useLicenseSharedEscalation(policy, null, { knownDatabases: WIPE_DATABASES })
}

/**
 * Waarom de app na een einde van de sessie herladen werd (`?sessie=…`, #188), of null.
 * Alleen in `shared`: in `personal` doet de parameter niets. Waarom die grens: de parameter is
 * gewone tekst in de URL die iedereen kan typen. Hij mag alleen een melding kiezen, nooit de modus
 * of het gedrag van de app wijzigen; de modus komt uitsluitend uit de build en de vlag (B-01).
 */
export function readSessionEnd(policy: DevicePolicy, search: string): SessionEndReason | null {
  if (policy.mode !== 'shared') return null
  return sessionEndReason(search)
}

/**
 * Een sessie in `shared` beëindigen (#188, ADR-0007 punt 3): alles van de origin wissen, ook
 * sessionStorage, en herladen naar `?sessie=<reden>`. Een dunne laag rond endSharedSession uit core,
 * met de databases van alle apps (B-58), zodat deze app geen eigen wiscode heeft.
 * `announce` volgt core: standaard alleen bij `afgemeld` naar de andere tabbladen. Inactiviteit
 * (`tabblad`) wist bewust alleen dit tabblad (B-46).
 */
export function endSession(
  reason: SessionEndReason,
  opts: Pick<EndSessionOptions, 'announce' | 'navigate' | 'openChannel'> & { end?: typeof endSharedSession } = {},
): Promise<WipeResult> {
  const { end = endSharedSession, ...rest } = opts
  return end({ knownDatabases: WIPE_DATABASES, reason, ...rest })
}

export interface WipeEverythingOptions {
  keyring: Pick<AppKeyring, 'forgetPasskeysAfterWipe'>
  /** Uit `keyring.passkeysBeforeWipe()`, vóór de bevestiging. `null`: niet te lezen. */
  passkeys: string[] | null
  wipe?: (deps: WipeDeps) => Promise<WipeResult>
  navigate?: (url: string) => void
}

/**
 * "Alles wissen op dit toestel" in `personal` (shell.md §2.5): wipeOrigin met sessionStorage en
 * de databases van alle apps. Waarom de hele origin en niet alleen Signaleringsplan: er is één
 * soort wissen voor de gebruiker (ADR-0007 punt 4), en een wis per app bestaat nog niet.
 * Waarom de passkeys pas na een geslaagde wis vergeten, en dan de vlag zetten (versleuteling.md
 * §11 punt 13): blijft de sleutel staan, dan opent de passkey nog iets. Na het wissen staat de
 * passkey uit, en dat moet de gebruiker na het herladen te zien krijgen (B-44). Liever te veel
 * waarschuwen: `null` (onleesbaar) telt als "er was een passkey".
 * Mislukt de wis, dan geen herlaadbeurt: de oproeper meldt het en de gebruiker kan opnieuw proberen.
 */
export async function wipeEverything({
  keyring,
  passkeys,
  wipe = wipeOrigin,
  navigate = (url) => window.location.replace(url),
}: WipeEverythingOptions): Promise<WipeResult> {
  const result = await wipe(browserWipeDeps({ knownDatabases: WIPE_DATABASES, withSession: true }))
  if (!result.ok) return result
  const withPasskey = passkeys === null || passkeys.length > 0
  if (passkeys && passkeys.length > 0) {
    try {
      await keyring.forgetPasskeysAfterWipe(passkeys)
    } catch {
      // Alleen lokaal (WebAuthn): mislukt dit, dan blijft er een passkey in de sleutelhanger die
      // niets meer opent. Geen gegevens, dus geen reden om het wissen te laten mislukken.
    }
  }
  // Na de wis van sessionStorage, anders verdwijnt de vlag meteen weer. Waarde altijd `1`.
  if (withPasskey) markFlag(PASSKEY_OFF_FLAG)
  navigate('./')
  return result
}
