/*
 * Wat de shell bij de start lokaal leest, vóór de eerste weergave (#107, shell.md §3, §4.5, §5.2).
 * Geen netwerk. Los van main.tsx zodat het testbaar is.
 *
 * ADR-0007 en shell.md §4.5: "`shared` wint altijd". Zegt een geldige gecachete licentietoken
 * `deviceMode: shared` terwijl deze pagina `personal` is, dan gedraagt de start zich als een
 * escalatie uit een ander tabblad (session.ts): meteen `shared`, de launcher niet tonen, wissen
 * zonder sessionStorage, markeren en herladen. Na het herladen leest readShellPolicy de markering
 * en start de shell in `shared` met de gewone wis-bij-start.
 */
import {
  SESSION_MSG_SHARED,
  needsSharedEscalation,
  postSessionMessage,
  type DevicePolicy,
  type SettingsStore,
} from '@binnenzak/core'
import type { TrustedJwks } from '@binnenzak/license'
import { heeftAppData, neemGratisAanBijAppData } from './kiezen'
import { escalateShell, type MutableModeSource } from './policy'
import { GEEN_LICENTIE, leesLicentie, type ShellLicentie } from './session/index'

export type ShellStart =
  /** De token legde `shared` op: niets tonen, wissen en herladen (escaleerBijStart). */
  | { kind: 'escaleren' }
  | { kind: 'launcher'; appData: boolean; licentie: ShellLicentie }

export interface LeesStartOpties {
  /** De policy bij de start (build plus markering in sessionStorage). */
  policy: DevicePolicy
  modeSource: MutableModeSource
  settings: SettingsStore
  indexedDB: IDBFactory | undefined
  localStorage: Storage | undefined
  /** Alleen voor tests; standaard de meegebouwde sleutels. */
  jwks?: TrustedJwks
  now?: () => number
}

export async function leesStart({ policy, modeSource, settings, indexedDB, localStorage, jwks, now }: LeesStartOpties): Promise<ShellStart> {
  // Eerst de licentie, vóór B-48 (neemGratisAanBijAppData): dat schrijft in localStorage, en bij
  // een token die `shared` oplegt mag de start niets meer blijvend schrijven, ook geen keuze.
  // In `shared` geen opslag: daar staat de token alleen in het geheugen van de app, en een restant
  // in localStorage is bij de start al gewist.
  let licentie = GEEN_LICENTIE
  try {
    licentie = await leesLicentie({
      gebruik: settings.get('gebruik'),
      storage: modeSource.get() === 'personal' ? (localStorage ?? null) : null,
      ...(jwks ? { jwks } : {}),
      ...(now ? { now } : {}),
    })
  } catch {
    // leesLicentie vangt zelf alles op; zonder licentie gelden de regels voor "geen geldige token".
  }

  // Waarom ook een verlopen token telt: leesLicentie geeft alleen claims terug met een geldige
  // handtekening van een meegebouwde sleutel. Verlopen gaat over de licentie (alleen-lezen), niet
  // over wat er op het toestel mag blijven; de organisatie zei `shared`, en dat is de strengere
  // kant (zoals de licentiesessie van Gezinsplan). Een vervalste token geeft hier null en kan de
  // shell dus niet laten wissen.
  // Waarom de modus van modeSource en niet policy.mode: dezelfde bron als de rest van de pagina.
  const huidig: DevicePolicy = { ...policy, mode: modeSource.get() }
  if (needsSharedEscalation(huidig, licentie.claims?.deviceMode ?? null)) {
    // Synchroon, vóór iets anders: vanaf nu schrijven de instellingen alleen nog in het geheugen.
    modeSource.toShared()
    return { kind: 'escaleren' }
  }

  // B-48: staan er al plannen, dan geldt "gratis" zonder kiesscherm. Pas na het wissen in `shared`
  // (main.tsx), zodat een restant van een vorige sessie het kiesscherm daar niet overslaat.
  const appData = await heeftAppData(indexedDB)
  neemGratisAanBijAppData(settings, appData)
  return { kind: 'launcher', appData, licentie }
}

export interface EscaleerOpties {
  /**
   * De andere tabbladen verwittigen, zoals escalateToShared in Gezinsplan doet bij een token.
   * Waarom: een ander tabblad in `personal` (bv. Gezinsplan met een open plan) zou anders na ons
   * wissen opnieuw in IndexedDB schrijven. Een vals bericht kan hoogstens laten wissen: de veilige
   * kant voor de privacy (sessionChannel.ts).
   */
  announce?: () => void
  /** Markeren en wissen zonder sessionStorage (policy.ts). */
  escalate?: () => Promise<unknown>
  reload?: () => void
}

export async function escaleerBijStart({
  announce = () => postSessionMessage(SESSION_MSG_SHARED),
  escalate = () => escalateShell(),
  reload = () => window.location.reload(),
}: EscaleerOpties = {}): Promise<void> {
  try {
    announce()
  } catch {
    // Het wissen van dit tabblad mag hier nooit op vastlopen.
  }
  try {
    await escalate()
  } catch {
    // Geen log: een browserfout kan inhoud citeren (ADR-0001). De markering staat (of niet); de
    // nieuwe pagina wist hoe dan ook opnieuw als ze `shared` start.
  }
  // Ook als het wissen (deels) mislukte: het geheugen moet weg.
  reload()
}
