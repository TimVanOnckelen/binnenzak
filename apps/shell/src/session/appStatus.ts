/*
 * Status per tegel en de licentiestate in de kop (#107 deel 3, shell.md §5.2). Puur.
 *
 * Waarom de tegelstatus gemak is en geen afdwinging (ADR-0005): de shell draait in de browser van
 * de gebruiker en kan omzeild worden. Het echte gedrag van een app blijft `licenseState` in de app
 * zelf (readonly met reden `app-niet-in-licentie`). Daarom valt elke twijfel hier uit op `actief`:
 * een vervalste of kapotte token mag een tegel nooit uitzetten, en een app die toch opent, beslist
 * zelf over bewerken (B-39). Openen en exporteren blijven altijd mogelijk.
 */
import type { Gebruik } from '@binnenzak/core'
import { licenseState } from '@binnenzak/license'
import { APPS, type AppEntry } from '../apps'
import type { ShellLicentie } from './licentie'

export type AppStatus = 'actief' | 'niet-in-abonnement'

export interface AppStatusInvoer {
  gebruik: Gebruik | null
  snapshot: ShellLicentie
}

export function appStatus(app: Pick<AppEntry, 'id'> | string, { gebruik, snapshot }: AppStatusInvoer): AppStatus {
  const id = typeof app === 'string' ? app : app.id
  // Gratis of geen keuze (B-10, shell.md §3.1): geen licentie nodig.
  if (gebruik !== 'organisatie') return 'actief'
  const apps = snapshot?.claims?.apps
  // Geen geldige token (ontbrekend, kapot, verlopen of zonder `apps`, B-39): de app start zelf in
  // alleen-lezen. Hier geen strengere status dan die van de app: de tegel blijft een link, want
  // openen, afdrukken en exporteren mogen. Dat de app dan alleen-lezen is, zeggen de kop
  // (kopStatus) en de tegel zelf (Tiles, `alleenLezen`), zodat ze elkaar niet tegenspreken.
  if (!Array.isArray(apps)) return 'actief'
  return apps.includes(id) ? 'actief' : 'niet-in-abonnement'
}

export type KopStatus = { state: 'grace'; graceUntil: number } | { state: 'readonly' } | null

export interface KopStatusInvoer extends AppStatusInvoer {
  now?: () => number
  apps?: readonly Pick<AppEntry, 'id'>[]
}

/**
 * De licentiestate voor de kop, of null als er niets te melden is. Eén keer, niet per tegel.
 * Waarom via een app uit de registry: `licenseState` rekent per app. `exp` en `graceUntil` gelden
 * voor de hele token, dus de eerste app in de licentie volstaat.
 */
export function kopStatus({ gebruik, snapshot, now = Date.now, apps = APPS }: KopStatusInvoer): KopStatus {
  if (gebruik !== 'organisatie') return null
  const claims = snapshot?.claims ?? null
  // B-39: aangemeld met de organisatie, maar nog nooit een geldige token: de apps zijn alleen-lezen.
  if (!claims || !Array.isArray(claims.apps)) return { state: 'readonly' }
  const app = apps.find((a) => claims.apps.includes(a.id))
  if (!app) return null
  const { state } = licenseState(claims, { app: app.id, now })
  if (state === 'grace') return { state, graceUntil: claims.graceUntil }
  if (state === 'readonly') return { state }
  return null
}
