/*
 * Vaste meldingen per foutcode (spec signaleringsplan.md §9, versleuteling.md §6, bestandsformaat.md §7).
 *
 * Waarom alleen een code en nooit `error.message`: een melding kan op een gedeeld scherm staan, en
 * een boodschap kan in theorie iets uit het bestand, een bestandsnaam of de zin dragen (ADR-0001,
 * B-16). Onze eigen fouten (FormatError, CryptoError, de connectors) hebben al een vaste
 * boodschap, maar daar steunen we niet op: wat de gebruiker ziet, komt altijd uit nl-BE.json.
 * Wat geen bekende fout is, krijgt de algemene tekst `mislukt`.
 */
import { CryptoError, FormatError, type CryptoErrorCode, type FormatErrorCode } from '@binnenzak/core'
import { classifyFileError, type FileErrorCode } from '@binnenzak/connectors'
import { t } from '../i18n'

/** De codes van §9 plus `groot` (een waarschuwing vanaf 5 MB, geen fout). */
export type FormatNoticeCode = FormatErrorCode | 'groot'

/**
 * Elke FormatErrorCode van core met haar tekst. Waarom een Record en geen switch met `default`:
 * een nieuwe code in core zonder tekst hier is zo een compileerfout, geen stille terugval.
 */
const FORMAT_TEXT: Record<FormatNoticeCode, () => string> = {
  'andere-app': () => t('formaat.andereApp'),
  ongeldig: () => t('formaat.ongeldig'),
  'nieuwere-payload': () => t('formaat.nieuwerePayload'),
  'te-groot': () => t('formaat.teGroot'),
  // `geen-json` en `geen-envelop` hebben dezelfde melding (bestandsformaat.md §7).
  'geen-json': () => t('formaat.geenBinnenzak'),
  'geen-envelop': () => t('formaat.geenBinnenzak'),
  'nieuwere-envelop': () => t('formaat.nieuwereEnvelop'),
  versleuteld: () => t('formaat.versleuteld'),
  groot: () => t('formaat.groot'),
}

export const FORMAT_ERROR_CODES = Object.keys(FORMAT_TEXT).filter((c) => c !== 'groot') as FormatErrorCode[]

const CRYPTO_TEXT: Record<CryptoErrorCode, () => string> = {
  'verkeerde-zin': () => t('versleuteling.fout.verkeerdeZin'),
  'onbekende-versleuteling': () => t('versleuteling.fout.onbekendeVersleuteling'),
  'ongeldige-versleuteling': () => t('versleuteling.fout.ongeldigeVersleuteling'),
  'zin-te-kort': () => t('versleuteling.fout.zinTeKort'),
  'zin-te-lang': () => t('versleuteling.fout.zinTeLang'),
  'zinnen-verschillen': () => t('versleuteling.fout.zinnenVerschillen'),
  'prf-niet-beschikbaar': () => t('versleuteling.fout.prfNietBeschikbaar'),
  'passkey-geannuleerd': () => t('versleuteling.fout.passkeyGeannuleerd'),
  'passkey-past-niet': () => t('versleuteling.fout.passkeyPastNiet'),
  'sleutel-kwijt': () => t('versleuteling.fout.sleutelKwijt'),
  'geen-webcrypto': () => t('versleuteling.fout.geenWebcrypto'),
  'herversleutelen-mislukt': () => t('versleuteling.fout.herversleutelenMislukt'),
  // Intern signaal (het ontgrendelscherm komt dan); deze tekst verschijnt alleen in een pad zonder dat scherm.
  vergrendeld: () => t('versleuteling.fout.vergrendeld'),
}

/** Vaste tekst per FormatErrorCode (en `groot`), opgelost bij het renderen. */
export const formatErrorText = (code: FormatNoticeCode): string => FORMAT_TEXT[code]()

/** Vaste tekst per CryptoErrorCode. Nooit de zin, sleutelmateriaal of de fout van de browser. */
export const cryptoErrorText = (code: CryptoErrorCode): string => CRYPTO_TEXT[code]()

export type FileOp = 'openen' | 'bewaren'

/** Vaste tekst bij een fout van de bestandsconnector. `geannuleerd` is geen fout en heeft geen tekst. */
export function fileErrorText(code: Exclude<FileErrorCode, 'geannuleerd'>, op: FileOp): string {
  switch (code) {
    case 'conflict':
      return t('bestand.conflict')
    case 'weg':
      return t('bestand.weg')
    case 'geen-toestemming':
      return t('bestand.geenToestemming')
    case 'mislukt':
      return op === 'openen' ? t('bestand.openMislukt') : t('bestand.bewarenMislukt')
  }
}

/** Elke code die een melding kan geven, of `geannuleerd` (geen melding). */
export type AppErrorCode = FormatErrorCode | CryptoErrorCode | FileErrorCode

/**
 * De code van een fout. Alleen via `instanceof` op onze eigen klassen, nooit via een `code`- of
 * `message`-veld van een willekeurig object: een object uit een bestand of een andere bron kan
 * zo'n veld vervalsen.
 */
export function errorCodeOf(error: unknown): AppErrorCode {
  if (error instanceof FormatError) return error.code
  if (error instanceof CryptoError) return error.code
  return classifyFileError(error)
}

/** De tekst voor een fout bij openen of bewaren, of null als de gebruiker annuleerde. */
export function errorText(error: unknown, op: FileOp): string | null {
  if (error instanceof FormatError) return formatErrorText(error.code)
  if (error instanceof CryptoError) return cryptoErrorText(error.code)
  const code = classifyFileError(error)
  return code === 'geannuleerd' ? null : fileErrorText(code, op)
}
