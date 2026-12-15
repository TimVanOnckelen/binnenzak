// Vertaalbare teksten (B-07, #15, #83), als factory voor elke binnenzak-app (#106).
//
// Waarom een factory en geen gedeelde catalogus: elke app (Gezinsplan, de shell, later #40) heeft
// een eigen nl-BE.json die mee gebundeld wordt. Een gedeelde catalogus zou de teksten van alle
// apps in elke bundle stoppen. De engine zelf (meervoud, terugval, Intl-notatie, taalwissel) is
// wel gedeeld, zodat de apps zich hetzelfde gedragen.
//
// Zonder dependency en zonder netwerk: de teksten zijn een gewoon object uit de bundle.
// Datum- en getalnotatie gaat via Intl met de actieve taal.
import { useSyncExternalStore } from 'react'

export const DEFAULT_LOCALE = 'nl-BE'

export type I18nParams = Record<string, string | number>
export type I18nMessages = Record<string, string>

export interface I18n {
  /** Voegt een vertaling toe (of vervangt ze). Wisselt niet zelf van taal. */
  registerMessages(locale: string, teksten: I18nMessages): void
  /** Dezelfde sleutel in alle geregistreerde talen. */
  allTranslations(key: string, params?: I18nParams): string[]
  getLocale(): string
  /** Wisselt van taal zonder herladen. Een niet-geregistreerde taal wordt genegeerd. */
  setLocale(locale: string): void
  /** Laat een component opnieuw renderen bij een taalwissel. Geeft de actieve taal terug. */
  useLocale(): string
  /**
   * Geeft de tekst voor een sleutel in de actieve taal. Met `n` in de parameters kiest ze de
   * meervoudsvorm (`sleutel_one` of `sleutel_other`). Een onbekende sleutel valt terug op de
   * standaardcatalogus en daarna op de sleutel zelf, zodat een fout zichtbaar is zonder dat de app
   * stukgaat.
   */
  t(key: string, params?: I18nParams): string
  /** 14/12/2026 */
  formatDate(d: Date | number): string
  /** 09:05 */
  formatTime(d: Date | number): string
}

const fill = (tekst: string, params?: I18nParams) =>
  params ? tekst.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : tekst

export function createI18n(standaard: I18nMessages, standaardTaal: string = DEFAULT_LOCALE): I18n {
  const catalogi = new Map<string, I18nMessages>([[standaardTaal, standaard]])
  let actief = standaardTaal
  const luisteraars = new Set<() => void>()

  const getLocale = () => actief
  const subscribe = (l: () => void) => {
    luisteraars.add(l)
    return () => void luisteraars.delete(l)
  }

  const zoek = (teksten: I18nMessages, key: string, params?: I18nParams) => {
    // Object.hasOwn: een sleutel als `constructor` of `__proto__` mag nooit iets van Object.prototype teruggeven.
    let tekst = Object.hasOwn(teksten, key) ? teksten[key] : undefined
    if (tekst === undefined && params && typeof params.n === 'number') {
      const vorm = `${key}_${new Intl.PluralRules(actief).select(params.n)}`
      tekst = Object.hasOwn(teksten, vorm) ? teksten[vorm] : Object.hasOwn(teksten, `${key}_other`) ? teksten[`${key}_other`] : undefined
    }
    return tekst
  }

  return {
    registerMessages(locale, teksten) {
      catalogi.set(locale, teksten)
    },
    allTranslations: (key, params) =>
      [...catalogi.values()].flatMap((m) => (Object.hasOwn(m, key) && typeof m[key] === 'string' ? [fill(m[key], params)] : [])),
    getLocale,
    setLocale(locale) {
      if (!catalogi.has(locale) || locale === actief) return
      actief = locale
      // WCAG 3.1.1: de pagina meldt de taal van de getoonde tekst.
      if (typeof document !== 'undefined') document.documentElement.lang = locale
      luisteraars.forEach((l) => l())
    },
    useLocale: () => useSyncExternalStore(subscribe, getLocale, getLocale),
    t(key, params) {
      const tekst = zoek(catalogi.get(actief)!, key, params) ?? zoek(standaard, key, params)
      return tekst === undefined ? key : fill(tekst, params)
    },
    formatDate: (d) => new Intl.DateTimeFormat(actief, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d),
    formatTime: (d) => new Intl.DateTimeFormat(actief, { hour: '2-digit', minute: '2-digit', hour12: false }).format(d),
  }
}
