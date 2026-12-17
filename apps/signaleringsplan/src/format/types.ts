/*
 * Het inhoudsmodel van Signaleringsplan, payload `schemaVersion` 1 (spec signaleringsplan.md §2
 * en §3, CC BY 4.0). Puur: geen DOM, geen opslag, geen netwerk.
 *
 * Onbekende velden blijven op elk niveau als eigen sleutels op het object staan (ADR-0003 punt 5,
 * spec §3.5). Daarom heeft elk type een indexsignatuur met `unknown`: wie een onbekend veld
 * leest, moet het eerst zelf controleren, en de app toont het nooit.
 */

/**
 * De zes tonen, in de vaste volgorde waarin "Fase toevoegen" ze uitdeelt (spec §2.2). Waarom een
 * gesloten lijst: kleur, pictogram en patroon volgen uit de toon (§7). Een kleur of klasse komt
 * nooit als vrije waarde uit het bestand in een stijl of klassenaam (spec §10 punt 6).
 */
export const TONEN = ['groen', 'oranje', 'rood', 'blauw', 'paars', 'grijs'] as const
export type Toon = (typeof TONEN)[number]

/** De twee weergaven (spec §3.3, §6.1). Ontbreekt `view`, dan geldt `bord`. */
export const VIEWS = ['bord', 'leesversie'] as const
export type View = (typeof VIEWS)[number]

/** De vier lijsten van een fase, in de volgorde van het schema en van het bord (spec §2.3). */
export const LIJSTEN = ['signalen', 'doen', 'nietDoen', 'triggers'] as const
export type Lijst = (typeof LIJSTEN)[number]

export interface Item {
  id: string
  /** HTML uit de subset van §3.3.1. In het geheugen altijd de uitvoer van de sanitizer. */
  html: string
  [onbekend: string]: unknown
}

export interface Fase {
  id: string
  naam: string
  toon: Toon
  omschrijving?: string
  signalen: Item[]
  doen: Item[]
  nietDoen: Item[]
  triggers: Item[]
  [onbekend: string]: unknown
}

export interface Kop {
  id: string
  voornaam: string
  achternaam?: string
  foto?: string | null
  opgesteldOp?: string | null
  evaluatieOp?: string | null
  opgesteldDoor?: string
  [onbekend: string]: unknown
}

export interface Contact {
  id: string
  rol: string
  naam?: string
  telefoon?: string
  wanneer?: string
  /** Mag naar een fase verwijzen die niet (meer) bestaat (verweesd, spec §3.3, §4.2 C3). */
  faseIds: string[]
  [onbekend: string]: unknown
}

export interface SignaleringsplanPayload {
  kop: Kop
  view?: View
  fasen: Fase[]
  contacten: Contact[]
  [onbekend: string]: unknown
}

/*
 * Twee soorten limieten (spec §3.3, "Waarom twee limieten"). Het schema aanvaardt de unie van twee
 * versies aan de editorlimiet, zodat samenvoegen nooit een ongeldig bestand oplevert. Tekstlimieten
 * zijn in beide gelijk, behalve de 300 zichtbare tekens van een item: die telt alleen de editor.
 * Tekens zijn Unicode-codepunten, zoals `maxLength` in JSON Schema.
 */

/** Wat de lezer en het schema aanvaarden. Dezelfde getallen als payload.v1.schema.json. */
export const SCHEMA_LIMITS = {
  fasenMin: 1,
  fasenMax: 12,
  itemsPerLijst: 40,
  contacten: 40,
  faseIdsPerContact: 12,
  voornaam: 60,
  achternaam: 80,
  opgesteldDoor: 120,
  faseNaam: 40,
  omschrijving: 200,
  itemHtml: 600,
  rol: 80,
  naam: 80,
  telefoon: 30,
  wanneer: 200,
} as const

/** Wat de editor toelaat (#180). Niet gebruikt door de lezer: een bestand erboven is geldig. */
export const EDITOR_LIMITS = {
  fasenMax: 6,
  faseNaamMin: 1,
  itemsPerLijst: 20,
  contacten: 20,
  itemZichtbaar: 300,
} as const
