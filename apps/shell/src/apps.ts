/*
 * Registry van de apps (#106, shell.md §5.1). Een vaste lijst die mee gebouwd wordt en nooit
 * opgehaald: een registry van een server zou netwerkverkeer en een nieuwe vertrouwensbron vragen
 * (ADR-0001). Wie een app toevoegt, voegt hier een regel toe met een contrastmeting voor de kleur.
 *
 * Contrastmeting (WCAG 2.x, tokens uit packages/ui/src/tokens.css, bewaakt in tokens.test.ts):
 * - Pictogram `--on-voering` (#1d1210) op `app-paars`: 4,86:1 in licht (#8b6cf6) en 6,71:1 in
 *   donker (#a38bff). Drempel 3:1 (WCAG 1.4.11).
 * - De naam staat niet op de kleur maar in de teksttokens (--ink, --ink-2): minstens 4,5:1.
 * Tint van de tegels: voering ±11° (lijkt op rood), app-mint ±162° (groen), app-amber ±37°
 * (oranje). Het Signaleringsplan toont zelf fasen in groen, oranje en rood; zijn tegel krijgt
 * daarom app-paars (±253°), meer dan 100° van elk van die drie (#186, shell.md §5.1).
 */
import type { ComponentType, SVGAttributes } from 'react'
import { ORIGIN_DATABASES, appOwnDatabases } from '@binnenzak/core'
import { GezinsplanIcon, NetwerkkaartIcon, SignaleringsplanIcon } from './icons'

export type AppKleur = 'voering' | 'app-mint' | 'app-paars' | 'app-amber'

export interface AppEntry {
  /** ^[a-z0-9-]{1,32}$, gelijk aan de waarde in de claim `apps` en aan de app-ID in de opslag. */
  id: string
  /** i18n-sleutel van de naam. */
  naamKey: string
  /** Canonieke URL, altijd met slash op het einde (shell.md §1.1). */
  pad: `/${string}/`
  kleur: AppKleur
  icoon: ComponentType<SVGAttributes<SVGElement>>
  /** false: "binnenkort", geen link en geen netwerk. */
  beschikbaar: boolean
  /** De databases van deze app, voor "Alles wissen" (shell.md §2.5). */
  databases: readonly string[]
}

export const APPS: readonly AppEntry[] = Object.freeze([
  {
    id: 'gezinsplan',
    naamKey: 'shell.app.gezinsplan',
    pad: '/gezinsplan/',
    kleur: 'voering',
    icoon: GezinsplanIcon,
    beschikbaar: true,
    // Uit de registry in core (originDatabases.ts), dezelfde bron als de connectors. De shell
    // importeert de connectors niet en opent de database nooit.
    databases: appOwnDatabases('gezinsplan'),
  },
  {
    // #186, B-58: het Signaleringsplan is de tweede beschikbare app; de Netwerkkaart wordt de derde.
    id: 'signaleringsplan',
    naamKey: 'shell.app.signaleringsplan',
    pad: '/signaleringsplan/',
    // Geen fasekleur (zie de kop van dit bestand).
    kleur: 'app-paars',
    icoon: SignaleringsplanIcon,
    beschikbaar: true,
    // Waarom ook hier en niet alleen in ORIGIN_DATABASES: "Alles wissen" raakt ze daar al, maar
    // het kiesscherm (APP_DATABASES, B-48) kijkt alleen naar de registry. Zonder deze regel zou
    // iemand met alleen een Signaleringsplan op het toestel opnieuw moeten kiezen.
    databases: appOwnDatabases('signaleringsplan'),
  },
  {
    // Werktitel uit #40 (B-49); geen verzonnen productnaam (B-31).
    id: 'netwerkkaart',
    naamKey: 'shell.app.netwerkkaart',
    pad: '/netwerkkaart/',
    kleur: 'app-mint',
    icoon: NetwerkkaartIcon,
    beschikbaar: false,
    databases: [],
  },
])

/**
 * Alles wat "Alles wissen" zeker moet raken, ook als `indexedDB.databases()` ontbreekt of faalt
 * (Firefox < 126): de databases van elke app en de gedeelde lijst met recente verwijzingen.
 * Waarom geen eigen kopie meer: de apps wissen met dezelfde lijst (ORIGIN_DATABASES in core). Twee
 * lijsten lopen uit elkaar, en dan wist de shell iets anders dan een app (reviewbevinding #172,
 * ADR-0007). apps.test.ts bewaakt dat elke database uit APPS erin staat.
 */
export const KNOWN_DATABASES: readonly string[] = ORIGIN_DATABASES
