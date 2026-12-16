/*
 * Register en allowlist van de weergaven van een plan (#158, docs/specs/weergaven.md §7 en §10, B-56).
 *
 * Waarom een vaste allowlist: de gekozen weergave staat in het plan (payloadveld `view`), dus ze
 * komt uit een onbetrouwbaar bestand. Alleen een exacte sleutel uit deze lijst telt; al het andere
 * (een onbekende naam, `null`, een getal, `__proto__`) geeft stil de mindmap. Stil, want een log
 * of melding over een waarde uit het bestand hoort niet in de app (ADR-0001).
 *
 * Waarom geen `register()` met globale toestand: het register is een gewone, onveranderlijke lijst
 * die de knoppengroep als prop krijgt. Een test geeft zo een eigen lijst mee, zonder de groep of
 * een module aan te passen, en er is niets dat tussen tests of tabbladen kan lekken.
 */
import type { ComponentType } from 'react'
import type { FamilyPlan, PageOrientation, PageSize } from '../types'
import { BoomView } from '../components/BoomView'
import { TabelView } from '../components/TabelView'
import { KaartenView } from '../components/KaartenView'
import { LevenswielView } from '../components/LevenswielView'

/**
 * Alle weergaven die het bestandsformaat kent (`enum` in payload.v4.schema.json). Een nieuwe
 * weergave vraagt een nieuwe schemaVersion, zodat een oudere app zo'n plan alleen-lezen opent.
 */
export const VIEW_KEYS = ['mindmap', 'boom', 'tabel', 'kaarten', 'levenswiel'] as const
export type ViewKey = (typeof VIEW_KEYS)[number]

export const DEFAULT_VIEW: ViewKey = 'mindmap'

/** Exacte vergelijking met de lijst: geen `in` of objectopzoeking, dus `__proto__` telt nooit. */
export const isViewKey = (value: unknown): value is ViewKey =>
  typeof value === 'string' && (VIEW_KEYS as readonly string[]).includes(value)

export interface ViewProps {
  plan: FamilyPlan
  pageSize: PageSize
  orientation: PageOrientation
  /** Alleen Kaarten (#161): bij afdrukken elke kaart op een eigen blad. Alleen in de pagina-state, nooit in het plan. */
  kaartPerBlad?: boolean
}

export interface ViewDefinition {
  key: ViewKey
  /** Sleutel in i18n/nl-BE.json voor het label van de knop. */
  labelKey: string
  /**
   * Hoe de weergave getoond wordt. De mindmap heeft er geen: die blijft `PlanPreview`, met
   * bewerken, verplaatsen, afdruk en export, en App toont ze rechtstreeks.
   */
  Component?: ComponentType<ViewProps>
}

/** De weergaven die deze build kan tonen. Boom en Tabel sinds #159, Kaarten en Levenswiel in #160. */
export const VIEWS: readonly ViewDefinition[] = [
  { key: 'mindmap', labelKey: 'weergaven.mindmap' },
  { key: 'boom', labelKey: 'weergaven.boom', Component: BoomView },
  { key: 'tabel', labelKey: 'weergaven.tabel', Component: TabelView },
  { key: 'kaarten', labelKey: 'weergaven.kaarten', Component: KaartenView },
  { key: 'levenswiel', labelKey: 'weergaven.levenswiel', Component: LevenswielView },
]

/**
 * De weergave die op het scherm komt voor een waarde uit het plan. Een waarde die in de
 * allowlist staat maar (nog) niet in het register, toont de mindmap; de waarde zelf blijft in het
 * plan, zodat een nieuwere build ze later wel toont.
 */
export function resolveView(value: unknown, views: readonly ViewDefinition[]): ViewKey {
  if (!isViewKey(value)) return DEFAULT_VIEW
  return views.some((v) => v.key === value) ? value : DEFAULT_VIEW
}
