/*
 * Wanneer de shell het kiesscherm toont (#107 deel 1, shell.md §3.1, B-48). Puur, zonder netwerk.
 *
 * Waarom een aparte functie: de regel bepaalt of iemand zonder account door kan, en moet dus
 * los van de UI te testen zijn, met elke combinatie.
 */
import type { Gebruik, SettingsStore } from '@binnenzak/core'
import { APPS } from './apps'

export interface KeuzeInvoer {
  /** De bewaarde keuze; alles buiten de allowlist telt als niet gezet (shell.md §2.2 regel 2). */
  gebruik: Gebruik | null
  /** Een aangemelde account in de MSAL-cache. Tot #21 altijd false. */
  heeftAccount: boolean
  /** De shell verwerkt de terugkeer van een aanmelding. Tot #21 altijd false. */
  verwerktRedirect: boolean
  /** Er staat al een app-database op het toestel (B-48). */
  heeftAppData: boolean
}

const isGebruik = (v: unknown): v is Gebruik => v === 'gratis' || v === 'organisatie'

/**
 * True als **alle** voorwaarden van shell.md §3.1 en B-48 waar zijn.
 * Waarom `=== true` voor de vlaggen: een onverwachte waarde (bv. uit een latere module) mag het
 * kiesscherm niet stil overslaan; bij twijfel tonen we de keuze, die op zich niets doet.
 */
export function moetKiezen({ gebruik, heeftAccount, verwerktRedirect, heeftAppData }: KeuzeInvoer): boolean {
  return !isGebruik(gebruik) && heeftAccount !== true && verwerktRedirect !== true && heeftAppData !== true
}

/**
 * De databases van de apps, zonder de gedeelde recente lijst: die lijst alleen is geen plan en
 * mag het kiesscherm niet overslaan.
 */
export const APP_DATABASES: readonly string[] = Object.freeze(APPS.flatMap((a) => a.databases))

/**
 * Staat er een app-database op het toestel (B-48)? Alleen `indexedDB.databases()`: lokaal, zonder
 * netwerk, en zonder iets te openen.
 * Waarom nooit `indexedDB.open` als terugval (Firefox < 126): open maakt een lege database aan als
 * ze niet bestaat. Dat zou een spoor achterlaten, en na een herlaadbeurt het kiesscherm voorgoed
 * overslaan. Zonder `databases()` tonen we dus het kiesscherm; "Gratis" kiezen kost één klik en
 * raakt geen gegevens.
 */
export async function heeftAppData(idb: IDBFactory | undefined, names: readonly string[] = APP_DATABASES): Promise<boolean> {
  try {
    if (!idb || typeof idb.databases !== 'function') return false
    const lijst: unknown = await idb.databases()
    if (!Array.isArray(lijst)) return false
    return lijst.some((d: unknown) => {
      const name = typeof d === 'object' && d !== null ? (d as { name?: unknown }).name : undefined
      return typeof name === 'string' && names.includes(name)
    })
  } catch {
    // Geblokkeerd of niet ondersteund: geen fout naar de gebruiker (shell.md §10.1), en nooit gelogd.
    return false
  }
}

/**
 * B-48: staan er al plannen en is er nog geen keuze, dan geldt "gratis" zonder kiesscherm. De
 * store bewaart dat alleen in `personal`; in `shared` leeft het in het geheugen.
 */
export function neemGratisAanBijAppData(settings: SettingsStore, appData: boolean) {
  if (appData === true && settings.get('gebruik') === null) settings.set('gebruik', 'gratis')
}
