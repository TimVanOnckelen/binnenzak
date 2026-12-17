/*
 * Een geopend bestand koppelen aan een document, en fouten van de bestandsconnector benoemen
 * (#11, ADR-0002; #172 verhuisd uit Gezinsplan, fileStorage.ts).
 *
 * Geen teksten: de app koppelt een code aan haar eigen zin (i18n, B-07).
 */
import { AbortError, ConflictError, NotFoundError, PermissionError } from './errors'
import type { FileConnector } from './file'
import type { DocumentRef } from './types'

/** Het bestand waarnaar "Bewaren als bestand" terugschrijft, gekoppeld aan één document. */
export interface FileLink {
  ref: DocumentRef
  docId: string
}

/**
 * Welke koppeling geldt nu: alleen als ze bij het lopende document hoort en de handle nog bestaat.
 * Waarom zo streng: terugschrijven naar het bestand van een ander document zou dat bestand stil
 * overschrijven.
 */
export const activeLink = (link: FileLink | null, docId: string, files: Pick<FileConnector, 'hasHandle'>): DocumentRef | null =>
  link && link.docId === docId && files.hasHandle(link.ref) ? link.ref : null

/**
 * Wat er misliep bij bewaren of openen, als vaste code (nooit de melding van de fout: die kan
 * inhoud of een bestandsnaam bevatten, ADR-0001).
 * - `geannuleerd`: de gebruiker sloot de kiezer; geen fout.
 * - `conflict`: het bestand veranderde intussen.
 * - `weg`: het bestand bestaat niet meer.
 * - `geen-toestemming`: de browser gaf geen schrijfrecht.
 * - `mislukt`: al het andere.
 */
export type FileErrorCode = 'geannuleerd' | 'conflict' | 'weg' | 'geen-toestemming' | 'mislukt'

export function classifyFileError(error: unknown): FileErrorCode {
  if (error instanceof AbortError) return 'geannuleerd'
  if (error instanceof ConflictError) return 'conflict'
  if (error instanceof NotFoundError) return 'weg'
  if (error instanceof PermissionError) return 'geen-toestemming'
  return 'mislukt'
}
