/*
 * Bestanden openen en bewaren via de bestandsconnector (#11, ADR-0002): de keuzes die App maakt,
 * als pure functies zodat ze testbaar zijn zonder echte bestandskiezer.
 */
import { classifyFileError, createFileConnector, type FileConnector } from '@binnenzak/connectors'
import { CryptoError, FormatError, stripBom } from '@binnenzak/core'
import type { OpenedPlan } from './format/gezinsplan'
import {
  textFileConflict,
  textFileGone,
  textFileNoPermission,
  textOpenFailed,
  textSaveFileFailed,
} from './components/texts'
import { cryptoErrorText, formatErrorText } from './format/gezinsplan'

/** Oude .gpl-bestanden blijven te openen; bewaren gebeurt altijd als .binnenzak (spec §5). */
export const createGezinsplanFileConnector = (): FileConnector =>
  createFileConnector({ extraOpenTypes: { 'application/octet-stream': ['.gpl'] } })

/*
 * FileLink en activeLink staan sinds #172 in @binnenzak/connectors (fileLink.ts), net als de
 * code per soort fout (classifyFileError). Hier blijft wat van Gezinsplan is: `.gpl`, welk geopend
 * plan gekoppeld mag worden, en de tekst bij elke code.
 */
export { activeLink, type FileLink } from '@binnenzak/connectors'

/**
 * Mag "Bewaren als bestand" later terugschrijven naar het bestand dat net geopend werd?
 * Alleen een `.binnenzak`-document van deze versie. Niet bij:
 * - een sjabloon: dat zou het sjabloon zelf overschrijven;
 * - een oudere schemaVersion: een oudere app kan het bestand daarna niet meer openen;
 * - een `.gpl`: dat zou een `.gpl`-bestand met een envelop vullen;
 * - alleen-lezen: dat wordt nooit bewaard (spec §4);
 * - een versleuteld bestand: terugschrijven zou het (zonder zin) als klare tekst overschrijven
 *   (versleuteling.md §4.1, geen stille klare kopie).
 */
export function canLinkOpenedFile(text: string, opened: OpenedPlan): boolean {
  return !opened.readOnly && !opened.encrypted && !opened.fromTemplate && opened.migratedFrom === null && stripBom(text).trimStart().startsWith('{')
}

export type FileErrorNotice = null | { text: string; offerSaveAsNew: boolean }

/**
 * Wat de gebruiker ziet na een mislukte save. Annuleren is geen fout. Bij een conflict, een
 * verdwenen bestand of geweigerde toestemming: de vraag om als nieuw bestand te bewaren, zodat
 * er nooit iets stil overschreven wordt en de gebruiker niets verliest.
 */
export function saveFileErrorNotice(error: unknown): FileErrorNotice {
  switch (classifyFileError(error)) {
    case 'geannuleerd':
      return null
    case 'conflict':
      return { text: textFileConflict(), offerSaveAsNew: true }
    case 'weg':
      return { text: textFileGone(), offerSaveAsNew: true }
    case 'geen-toestemming':
      return { text: textFileNoPermission(), offerSaveAsNew: true }
    case 'mislukt':
      return { text: textSaveFileFailed(), offerSaveAsNew: false }
  }
}

/** Wat de gebruiker ziet na een mislukte open. Een FormatError krijgt de vaste tekst per code. */
export function openFileErrorText(error: unknown): string | null {
  if (classifyFileError(error) === 'geannuleerd') return null
  if (error instanceof FormatError) return formatErrorText(error.code)
  if (error instanceof CryptoError) return cryptoErrorText(error.code)
  return textOpenFailed()
}
