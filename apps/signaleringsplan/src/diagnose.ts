/*
 * Diagnoserapport zonder inhoud van Signaleringsplan (#178, B-16, ADR-0001, spec §5.1). De logica,
 * de allowlists en de vaste velden staan in @binnenzak/core (diagnose.ts), zoals in Gezinsplan;
 * hier alleen de naam in de kop en de build-define van Vite. Het rapport gaat alleen naar het
 * klembord, nooit naar een server.
 */
import { buildDiagnose as buildCoreDiagnose, type DiagnoseInput as CoreDiagnoseInput } from '@binnenzak/core'

declare const __BINNENZAK_VERSION__: string | undefined
declare const __BINNENZAK_BUILD__: string | undefined

export type DiagnoseInput = Omit<CoreDiagnoseInput, 'appName'>

/** Het rapport als gewone tekst. Past altijd binnen MAX_REPORT_BYTES. */
export const buildDiagnose = (i: DiagnoseInput): string => buildCoreDiagnose({ ...i, appName: 'Signaleringsplan' })

/** De versie en build-hash van deze build (Vite `define`), of `onbekend` zonder. */
export const appVersion = () => (typeof __BINNENZAK_VERSION__ === 'string' ? __BINNENZAK_VERSION__ : 'onbekend')
export const appBuild = () => (typeof __BINNENZAK_BUILD__ === 'string' ? __BINNENZAK_BUILD__ : 'onbekend')
