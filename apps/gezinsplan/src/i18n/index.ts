// Vertaalbare teksten (B-07, #15, #83). Zelf gebouwd en zonder dependency: de teksten staan in
// nl-BE.json, worden mee gebundeld en er is geen netwerkverkeer. Datum- en getalnotatie gaat
// via Intl met de actieve taal. Een tweede taal toevoegen = een tweede JSON met dezelfde sleutels,
// geregistreerd met `registerMessages`. Wisselen kan zonder herladen met `setLocale`; componenten
// die meeverschuiven gebruiken `useLocale()`.
import { useSyncExternalStore } from 'react'
import nlBE from './nl-BE.json'

export const DEFAULT_LOCALE = 'nl-BE'

export type TextKey = keyof typeof nlBE
type Params = Record<string, string | number>
type Messages = Record<string, string>

const catalogi = new Map<string, Messages>([[DEFAULT_LOCALE, nlBE as Messages]])
let actief = DEFAULT_LOCALE
const luisteraars = new Set<() => void>()

/** Voegt een vertaling toe (of vervangt ze). Wisselt niet zelf van taal. */
export function registerMessages(locale: string, teksten: Messages) {
  catalogi.set(locale, teksten)
}

/** Dezelfde sleutel in alle geregistreerde talen, bv. om een tekst te herkennen die in een andere taal bewaard werd. */
export const allTranslations = (key: string, params?: Params): string[] =>
  [...catalogi.values()].flatMap((m) => (m[key] === undefined ? [] : [fill(m[key], params)]))

export const getLocale = () => actief

/** Wisselt van taal zonder herladen. Een niet-geregistreerde taal wordt genegeerd. */
export function setLocale(locale: string) {
  if (!catalogi.has(locale) || locale === actief) return
  actief = locale
  // WCAG 3.1.1: de pagina meldt de taal van de getoonde tekst.
  if (typeof document !== 'undefined') document.documentElement.lang = locale
  luisteraars.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  luisteraars.add(l)
  return () => void luisteraars.delete(l)
}

/** Laat een component opnieuw renderen bij een taalwissel. Geeft de actieve taal terug. */
export const useLocale = () => useSyncExternalStore(subscribe, getLocale, getLocale)

const fill = (tekst: string, params?: Params) =>
  params ? tekst.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : tekst

/**
 * Geeft de tekst voor een sleutel in de actieve taal. Met `n` in de parameters kiest ze de
 * meervoudsvorm (`sleutel_one` of `sleutel_other`). Een onbekende sleutel valt terug op nl-BE
 * en daarna op de sleutel zelf, zodat een fout zichtbaar is zonder dat de app stukgaat.
 */
export function t(key: string, params?: Params): string {
  const zoek = (teksten: Messages) => {
    let tekst = teksten[key]
    if (tekst === undefined && params && typeof params.n === 'number') {
      tekst = teksten[`${key}_${new Intl.PluralRules(actief).select(params.n)}`] ?? teksten[`${key}_other`]
    }
    return tekst
  }
  const tekst = zoek(catalogi.get(actief)!) ?? zoek(nlBE as Messages)
  return tekst === undefined ? key : fill(tekst, params)
}

/** 14/12/2026 */
export const formatDate = (d: Date | number) =>
  new Intl.DateTimeFormat(actief, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)
/** 09:05 */
export const formatTime = (d: Date | number) =>
  new Intl.DateTimeFormat(actief, { hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
