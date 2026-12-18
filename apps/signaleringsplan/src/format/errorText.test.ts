import { describe, expect, it } from 'vitest'
import { CRYPTO_ERROR_CODES, CryptoError, FormatError, type FormatErrorCode } from '@binnenzak/core'
import { AbortError, ConflictError, NotFoundError, PermissionError } from '@binnenzak/connectors'
import nlBE from '../i18n/nl-BE.json'
import { cryptoErrorText, errorCodeOf, errorText, fileErrorText, formatErrorText, FORMAT_ERROR_CODES } from './errorText'

/*
 * Spec signaleringsplan.md §9 en versleuteling.md §6: een fout heeft een code, de melding komt uit
 * i18n, en nooit inhoud of de boodschap van de fout zelf (ADR-0001, B-16).
 */

const teksten = new Set(Object.values(nlBE as Record<string, string>))
const MARKER = 'MARKER-naam-Geheim-Kind'

/** Een fout met de juiste klasse, maar een boodschap vol inhoud: die mag nergens opduiken. */
function metInhoud<T extends Error>(e: T): T {
  Object.defineProperty(e, 'message', { value: `${MARKER} jan.janssens@voorbeeld.test` })
  return e
}

describe('formatErrorText (spec §9)', () => {
  it('kent elke FormatErrorCode van core', () => {
    // Een nieuwe code in core zonder tekst hier laat deze test falen (compile-time via de Record).
    const alle: FormatErrorCode[] = ['te-groot', 'geen-json', 'geen-envelop', 'nieuwere-envelop', 'andere-app', 'versleuteld', 'ongeldig', 'nieuwere-payload']
    expect([...FORMAT_ERROR_CODES].sort()).toEqual([...alle].sort())
  })

  it.each([...FORMAT_ERROR_CODES, 'groot' as const])('%s heeft een vaste, niet-lege tekst uit nl-BE.json', (code) => {
    const tekst = formatErrorText(code)
    expect(tekst.trim()).not.toBe('')
    expect(teksten.has(tekst)).toBe(true)
  })

  it('noemt Signaleringsplan, niet Gezinsplan', () => {
    for (const code of [...FORMAT_ERROR_CODES, 'groot' as const]) expect(formatErrorText(code)).not.toMatch(/Gezinsplan/)
  })
})

describe('cryptoErrorText (versleuteling.md §6)', () => {
  it.each(CRYPTO_ERROR_CODES)('%s heeft een vaste, niet-lege tekst uit nl-BE.json', (code) => {
    const tekst = cryptoErrorText(code)
    expect(tekst.trim()).not.toBe('')
    expect(teksten.has(tekst)).toBe(true)
    expect(tekst).not.toMatch(/Gezinsplan/)
  })
})

describe('fileErrorText', () => {
  it.each(['conflict', 'weg', 'geen-toestemming', 'mislukt'] as const)('%s heeft een tekst bij openen en bij bewaren', (code) => {
    for (const op of ['openen', 'bewaren'] as const) {
      const tekst = fileErrorText(code, op)
      expect(teksten.has(tekst)).toBe(true)
    }
  })
})

describe('errorCodeOf en errorText: alleen de code, nooit error.message', () => {
  it.each([
    [metInhoud(new FormatError('ongeldig')), 'ongeldig'],
    [metInhoud(new CryptoError('verkeerde-zin')), 'verkeerde-zin'],
    [metInhoud(new ConflictError()), 'conflict'],
    [metInhoud(new NotFoundError()), 'weg'],
    [metInhoud(new PermissionError()), 'geen-toestemming'],
    [metInhoud(new Error('x')), 'mislukt'],
    [metInhoud(new TypeError('x')), 'mislukt'],
  ])('%s → %s', (fout, code) => {
    expect(errorCodeOf(fout)).toBe(code)
    for (const op of ['openen', 'bewaren'] as const) {
      const tekst = errorText(fout, op)
      expect(tekst).not.toBeNull()
      expect(tekst).not.toContain(MARKER)
      expect(tekst).not.toContain('@')
      expect(teksten.has(tekst!)).toBe(true)
    }
  })

  it('een geannuleerde kiezer is geen fout: geen tekst', () => {
    expect(errorCodeOf(new AbortError())).toBe('geannuleerd')
    expect(errorText(new AbortError(), 'openen')).toBeNull()
  })

  it('een waarde die geen fout is (string, object met message) wordt nooit tekst', () => {
    expect(errorText(`${MARKER}`, 'openen')).toBe(fileErrorText('mislukt', 'openen'))
    expect(errorText({ message: MARKER, code: MARKER }, 'bewaren')).toBe(fileErrorText('mislukt', 'bewaren'))
  })
})
