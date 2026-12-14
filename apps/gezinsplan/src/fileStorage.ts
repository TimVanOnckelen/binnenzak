/*
 * Bestanden openen en bewaren via de bestandsconnector (#11, ADR-0002): de keuzes die App maakt,
 * als pure functies zodat ze testbaar zijn zonder echte bestandskiezer.
 */
import { AbortError, ConflictError, NotFoundError, PermissionError, createFileConnector, type DocumentRef, type FileConnector } from '@binnenzak/connectors'
import { CryptoError, FormatError, stripBom } from '@binnenzak/core'
import type { OpenedPlan } from './format/gezinsplan'
import {
  TEXT_FILE_CONFLICT,
  TEXT_FILE_GONE,
  TEXT_FILE_NO_PERMISSION,
  TEXT_OPEN_FAILED,
  TEXT_SAVE_FILE_FAILED,
} from './components/texts'
import { CRYPTO_ERROR_TEXT, FORMAT_ERROR_TEXT } from './format/gezinsplan'

/** Oude .gpl-bestanden blijven te openen; bewaren gebeurt altijd als .binnenzak (spec §5). */
export const createGezinsplanFileConnector = (): FileConnector =>
  createFileConnector({ extraOpenTypes: { 'application/octet-stream': ['.gpl'] } })

/** Het bestand waarnaar "Bewaren als bestand" terugschrijft, gekoppeld aan één document. */
export interface FileLink {
  ref: DocumentRef
  docId: string
}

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

/** Welke koppeling geldt nu: alleen als ze bij het lopende document hoort en de handle nog bestaat. */
export const activeLink = (link: FileLink | null, docId: string, files: Pick<FileConnector, 'hasHandle'>): DocumentRef | null =>
  link && link.docId === docId && files.hasHandle(link.ref) ? link.ref : null

export type FileErrorNotice = null | { text: string; offerSaveAsNew: boolean }

/**
 * Wat de gebruiker ziet na een mislukte save. Annuleren is geen fout. Bij een conflict, een
 * verdwenen bestand of geweigerde toestemming: de vraag om als nieuw bestand te bewaren, zodat
 * er nooit iets stil overschreven wordt en de gebruiker niets verliest.
 */
export function saveFileErrorNotice(error: unknown): FileErrorNotice {
  if (error instanceof AbortError) return null
  if (error instanceof ConflictError) return { text: TEXT_FILE_CONFLICT, offerSaveAsNew: true }
  if (error instanceof NotFoundError) return { text: TEXT_FILE_GONE, offerSaveAsNew: true }
  if (error instanceof PermissionError) return { text: TEXT_FILE_NO_PERMISSION, offerSaveAsNew: true }
  return { text: TEXT_SAVE_FILE_FAILED, offerSaveAsNew: false }
}

/** Wat de gebruiker ziet na een mislukte open. Een FormatError krijgt de vaste tekst per code. */
export function openFileErrorText(error: unknown): string | null {
  if (error instanceof AbortError) return null
  if (error instanceof FormatError) return FORMAT_ERROR_TEXT[error.code]
  if (error instanceof CryptoError) return CRYPTO_ERROR_TEXT[error.code]
  return TEXT_OPEN_FAILED
}
