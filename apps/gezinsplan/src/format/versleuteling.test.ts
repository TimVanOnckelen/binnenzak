import { describe, expect, it } from 'vitest'
import { CRYPTO_ERROR_CODES, CryptoError, FormatError } from '@binnenzak/core'
import { ajvValidate, fixture } from '../../../../packages/core/src/testkit'
import {
  CRYPTO_ERROR_TEXT,
  FORMAT_ERROR_TEXT,
  encryptPlanText,
  needsPassphrase,
  openEncryptedText,
  openText,
  serializePlan,
} from './gezinsplan'
import { canLinkOpenedFile, openFileErrorText } from '../fileStorage'

// Spec docs/specs/versleuteling.md §4.1, §5.5, §6. Alleen fictieve gegevens.

const ZIN = 'paars konijn fietst traag'
const PLAN = fixture('geldig/plan-v2.binnenzak').text

describe('versleuteld exporteren en openen (laag 3)', () => {
  it('een plan versleutelen en opnieuw openen geeft hetzelfde plan', async () => {
    const plain = openText(PLAN)
    const text = await encryptPlanText(serializePlan(plain.plan, plain.meta), ZIN)
    expect(ajvValidate.envelope(JSON.parse(text))).toBe(true)
    // Met spaties en leestekens: kan nooit toevallig in base64 staan (een korte naam als "Sam" wel).
    expect(text).not.toContain('Sterke punten')
    expect(text).not.toContain('wiskunde, techniek')
    // Het synchrone pad herkent het en vraagt de zin (spec §5.5).
    let error: unknown
    try {
      openText(text)
    } catch (e) {
      error = e
    }
    expect(needsPassphrase(error)).toBe(true)
    const opened = await openEncryptedText(text, ZIN)
    expect(opened.plan).toEqual(plain.plan)
    expect(opened.encrypted).toBe(true)
  }, 20_000)

  it('een verkeerde zin geeft verkeerde-zin met een duidelijke melding', async () => {
    const text = fixture('geldig/versleuteld-pbkdf2.binnenzak').text
    const e = await openEncryptedText(text, 'niet de juiste zin hier').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(CryptoError)
    expect((e as CryptoError).code).toBe('verkeerde-zin')
    expect(openFileErrorText(e)).toBe(CRYPTO_ERROR_TEXT['verkeerde-zin'])
  }, 20_000)

  it('de vaste fixture opent met de bekende zin als plan, met history en comments in de meta', async () => {
    const opened = await openEncryptedText(fixture('geldig/versleuteld-pbkdf2.binnenzak').text, 'binnenzak fixture zin één')
    expect(opened.plan.familyMember.name).toBe('Sam')
    expect((opened.meta.envelope.comments as unknown[]).length).toBe(1)
    expect(opened.meta.envelope.encryption).toBeNull()
  }, 20_000)

  it('§5.4: de oude fixture van #10 geeft onbekende-versleuteling', async () => {
    const e = await openEncryptedText(fixture('geldig/versleuteld.binnenzak').text, ZIN).catch((x: unknown) => x)
    expect((e as CryptoError).code).toBe('onbekende-versleuteling')
  })

  it('een geopend versleuteld bestand wordt nooit gekoppeld om te overschrijven (§4.1)', async () => {
    const text = fixture('geldig/versleuteld-pbkdf2.binnenzak').text
    const opened = await openEncryptedText(text, 'binnenzak fixture zin één')
    expect(canLinkOpenedFile(text, opened)).toBe(false)
  }, 20_000)

  it('geen bestand dat geen JSON is', async () => {
    const e = await openEncryptedText('geen json', ZIN).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(FormatError)
  })
})

describe('meldingen (§6)', () => {
  it('elke code heeft een vaste tekst, zonder placeholders', () => {
    for (const code of CRYPTO_ERROR_CODES) {
      expect(CRYPTO_ERROR_TEXT[code], code).toMatch(/^[A-Z].+\.$/)
    }
  })
  it('de melding van versleuteld verwijst naar Openen (§6)', () => {
    expect(FORMAT_ERROR_TEXT.versleuteld).toBe('Dit bestand is versleuteld. Open het via Openen, dan vraagt Gezinsplan de wachtwoordzin.')
  })
  it('teksten uit de spec', () => {
    expect(CRYPTO_ERROR_TEXT['verkeerde-zin']).toBe('De wachtwoordzin klopt niet, of het bestand is beschadigd. Probeer opnieuw.')
    expect(CRYPTO_ERROR_TEXT['zin-te-kort']).toBe('Kies een wachtwoordzin van minstens 12 tekens. Een paar losse woorden werkt goed.')
    expect(CRYPTO_ERROR_TEXT['prf-niet-beschikbaar']).toBe('Ontgrendelen met een passkey kan niet op dit toestel. Je gegevens blijven versleuteld met de sleutel van dit toestel.')
  })
  it('een FormatError van een versleuteld bestand gaat niet verloren in openFileErrorText', () => {
    expect(openFileErrorText(new FormatError('versleuteld'))).toBe(FORMAT_ERROR_TEXT.versleuteld)
  })
})
