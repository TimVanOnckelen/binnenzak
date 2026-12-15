import { describe, expect, it } from 'vitest'
import { CRYPTO_ERROR_CODES, CryptoError, isCryptoError } from './errors'

describe('CryptoError', () => {
  it('draagt alleen de code, ook in String, stack en JSON (ADR-0001)', () => {
    for (const code of CRYPTO_ERROR_CODES) {
      const e = new CryptoError(code)
      expect(e.code).toBe(code)
      expect(e.name).toBe('CryptoError')
      expect(e.message).toBe(`binnenzak-versleuteling: ${code}`)
      expect(isCryptoError(e)).toBe(true)
      expect(JSON.parse(JSON.stringify(e))).toEqual({ code, name: 'CryptoError' })
    }
  })

  it('bevat de codes van spec §6', () => {
    expect(CRYPTO_ERROR_CODES).toEqual(expect.arrayContaining([
      'verkeerde-zin', 'onbekende-versleuteling', 'ongeldige-versleuteling', 'zin-te-kort', 'zinnen-verschillen',
      'prf-niet-beschikbaar', 'passkey-geannuleerd', 'passkey-past-niet', 'sleutel-kwijt', 'geen-webcrypto',
      'herversleutelen-mislukt',
    ]))
  })
})
