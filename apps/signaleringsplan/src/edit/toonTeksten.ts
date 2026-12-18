/*
 * De teksten van een toon (spec §7.1): naam en vorm, als woorden. Zo zijn ze er ook voor wie de kleur
 * niet ziet (WCAG 1.4.1). Letterlijke sleutels, zodat de i18n-test ze kan natrekken.
 */
import { t } from '../i18n'
import type { Toon } from '../format/types'

const NAAM: Record<Toon, () => string> = {
  groen: () => t('editor.toon.groen'),
  oranje: () => t('editor.toon.oranje'),
  rood: () => t('editor.toon.rood'),
  blauw: () => t('editor.toon.blauw'),
  paars: () => t('editor.toon.paars'),
  grijs: () => t('editor.toon.grijs'),
}
const VORM: Record<Toon, () => string> = {
  groen: () => t('editor.toon.vorm.groen'),
  oranje: () => t('editor.toon.vorm.oranje'),
  rood: () => t('editor.toon.vorm.rood'),
  blauw: () => t('editor.toon.vorm.blauw'),
  paars: () => t('editor.toon.vorm.paars'),
  grijs: () => t('editor.toon.vorm.grijs'),
}

export const toonNaam = (toon: Toon): string => NAAM[toon]()
export const toonVorm = (toon: Toon): string => VORM[toon]()
