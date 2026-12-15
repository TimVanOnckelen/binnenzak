// Teksten van de shell (B-07). De engine is gedeeld (@binnenzak/ui, createI18n, #106); de
// catalogus is eigen aan de shell en wordt mee gebundeld: geen netwerkverkeer.
import { DEFAULT_LOCALE, createI18n } from '@binnenzak/ui'
import nlBE from './nl-BE.json'

export type TextKey = keyof typeof nlBE

const i18n = createI18n(nlBE as Record<string, string>, DEFAULT_LOCALE)

export const t = i18n.t
export const setLocale = i18n.setLocale
export const useLocale = i18n.useLocale
export const formatDate = i18n.formatDate
export const formatTime = i18n.formatTime
