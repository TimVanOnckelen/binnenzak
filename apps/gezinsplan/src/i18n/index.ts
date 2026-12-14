// Vertaalbare teksten (B-07, #15). Zelf gebouwd en zonder dependency: de teksten staan in
// nl-BE.json, worden mee gebundeld en er is geen netwerkverkeer. Datum- en getalnotatie gaat
// via Intl met nl-BE. Een tweede taal toevoegen = een tweede JSON met dezelfde sleutels.
import nlBE from './nl-BE.json'

export const LOCALE = 'nl-BE'

export type TextKey = keyof typeof nlBE
type Params = Record<string, string | number>

const plural = new Intl.PluralRules(LOCALE)

const fill = (tekst: string, params?: Params) =>
  params ? tekst.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : tekst

/**
 * Geeft de tekst voor een sleutel. Met `n` in de parameters kiest ze de meervoudsvorm
 * (`sleutel_one` of `sleutel_other`). Een onbekende sleutel geeft de sleutel zelf terug,
 * zodat een fout zichtbaar is zonder dat de app stukgaat.
 */
export function t(key: string, params?: Params): string {
  const teksten = nlBE as Record<string, string>
  let tekst = teksten[key]
  if (tekst === undefined && params && typeof params.n === 'number') {
    tekst = teksten[`${key}_${plural.select(params.n)}`] ?? teksten[`${key}_other`]
  }
  return tekst === undefined ? key : fill(tekst, params)
}

const datum = new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' })
const tijd = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false })
const getal = new Intl.NumberFormat(LOCALE)

/** 14/12/2026 */
export const formatDate = (d: Date | number) => datum.format(d)
/** 09:05 */
export const formatTime = (d: Date | number) => tijd.format(d)
/** 1.234,5 */
export const formatNumber = (n: number) => getal.format(n)
