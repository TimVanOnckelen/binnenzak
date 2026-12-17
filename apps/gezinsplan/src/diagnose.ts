/*
 * Diagnoserapport zonder inhoud van Gezinsplan (#30, B-16, ADR-0001). De logica, de allowlists en
 * de vaste velden staan sinds #174 in @binnenzak/core (diagnose.ts); hier staat alleen wat bij
 * Gezinsplan hoort: de naam in de kop en de build-define van Vite.
 */
import { buildDiagnose as buildCoreDiagnose, type DiagnoseInput as CoreDiagnoseInput } from '@binnenzak/core'

export {
  DIAGNOSE_EXTRA_FIELDS,
  KNOWN_ERROR_CODES,
  MAX_ERROR_CODES,
  MAX_REPORT_BYTES,
  clearRecordedErrors,
  describeBrowser,
  errorName,
  logError,
  logErrorCode,
  recentErrors,
  recordErrorCode,
  safeCode,
  type DiagnoseExtra,
  type ErrorEntry,
} from '@binnenzak/core'

declare const __BINNENZAK_VERSION__: string | undefined
declare const __BINNENZAK_BUILD__: string | undefined

export type DiagnoseInput = Omit<CoreDiagnoseInput, 'appName'>

/** Het rapport als gewone tekst, compact en leesbaar. Past altijd binnen MAX_REPORT_BYTES. */
export const buildDiagnose = (i: DiagnoseInput): string => buildCoreDiagnose({ ...i, appName: 'Gezinsplan' })

/** De versie en build-hash van deze build (Vite `define`), of `onbekend` zonder. */
export const appVersion = () => (typeof __BINNENZAK_VERSION__ === 'string' ? __BINNENZAK_VERSION__ : 'onbekend')
export const appBuild = () => (typeof __BINNENZAK_BUILD__ === 'string' ? __BINNENZAK_BUILD__ : 'onbekend')
