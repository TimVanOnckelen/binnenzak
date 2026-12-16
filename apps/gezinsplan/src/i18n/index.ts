// Vertaalbare teksten (B-07, #15, #83). De engine staat sinds #106 in @binnenzak/ui (createI18n),
// gedeeld met de shell; de teksten van Gezinsplan blijven in nl-BE.json en worden mee gebundeld.
// Er is geen netwerkverkeer. Een tweede taal toevoegen = een tweede JSON met dezelfde sleutels,
// geregistreerd met `registerMessages`. Wisselen kan zonder herladen met `setLocale`; componenten
// die meeverschuiven gebruiken `useLocale()`.
import { DEFAULT_LOCALE, createI18n } from '@binnenzak/ui'
import { configureExportTexts, exportNlBE } from '@binnenzak/export'
import nlBE from './nl-BE.json'

export { DEFAULT_LOCALE }

export type TextKey = keyof typeof nlBE

const i18n = createI18n({ ...exportNlBE, ...(nlBE as Record<string, string>) }, DEFAULT_LOCALE)

export const registerMessages = i18n.registerMessages
/** Dezelfde sleutel in alle geregistreerde talen, bv. om een tekst te herkennen die in een andere taal bewaard werd. */
export const allTranslations = i18n.allTranslations
export const getLocale = i18n.getLocale
export const setLocale = i18n.setLocale
export const useLocale = i18n.useLocale
export const t = i18n.t
/** 14/12/2026 */
export const formatDate = i18n.formatDate
/** 09:05 */
export const formatTime = i18n.formatTime

// De PDF-voettekst gebruikt dezelfde vertaalfunctie en datumnotatie als de rest van de app (#173).
configureExportTexts({ t, formatDate, formatTime })
