/*
 * Registry van de apps (#106, shell.md §5.1). Een vaste lijst die mee gebouwd wordt en nooit
 * opgehaald: een registry van een server zou netwerkverkeer en een nieuwe vertrouwensbron vragen
 * (ADR-0001). Wie een app toevoegt, voegt hier een regel toe met een contrastmeting voor de kleur.
 */
import type { ComponentType, SVGAttributes } from 'react'
import { RECENT_DATABASE } from '@binnenzak/core'
import { GezinsplanIcon, NetwerkkaartIcon } from './icons'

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
    // Gelijk aan databaseName('gezinsplan') en keyDatabaseName('gezinsplan'); apps.test.ts bewaakt
    // dat. Bewust als tekst: de shell importeert de connectors niet en opent de database nooit.
    databases: ['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels'],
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
 */
export const KNOWN_DATABASES: readonly string[] = Object.freeze([...APPS.flatMap((a) => a.databases), RECENT_DATABASE])
