import { describe, expect, it } from 'vitest'
import { CRYPTO_ERROR_CODES, CryptoError, FormatError, newComment } from '@binnenzak/core'
import { ajvValidate, fixture } from '../../../../packages/core/src/testkit'
import {
  cryptoErrorText,
  formatErrorText,
  encryptPlanText,
  needsPassphrase,
  openEncryptedText,
  commentsOf,
  historyOf,
  openText,
  serializePlan,
  withCollaboration,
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
    expect(openFileErrorText(e)).toBe(cryptoErrorText('verkeerde-zin'))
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
      expect(cryptoErrorText(code), code).toMatch(/^[A-Z].+\.$/)
    }
  })
  it('de melding van versleuteld verwijst naar Openen (§6)', () => {
    expect(formatErrorText('versleuteld')).toBe('Dit bestand is versleuteld. Open het via Openen, dan vraagt Gezinsplan de wachtwoordzin.')
  })
  it('teksten uit de spec', () => {
    expect(cryptoErrorText('verkeerde-zin')).toBe('De wachtwoordzin klopt niet, of het bestand is beschadigd. Probeer opnieuw.')
    expect(cryptoErrorText('zin-te-kort')).toBe('Kies een wachtwoordzin van minstens 12 tekens. Een paar losse woorden werkt goed.')
    expect(cryptoErrorText('prf-niet-beschikbaar')).toBe('Ontgrendelen met een passkey kan niet op dit toestel. Je gegevens blijven versleuteld met de sleutel van dit toestel.')
  })
  it('een FormatError van een versleuteld bestand gaat niet verloren in openFileErrorText', () => {
    expect(openFileErrorText(new FormatError('versleuteld'))).toBe(formatErrorText('versleuteld'))
  })
})

describe('opmerkingen en geschiedenis van #24 in een versleuteld bestand (ADR-0012, B-24)', () => {
  it('belanden in het binnenste object: geen markeertekst of naam leesbaar in het bestand, wel terug na openen', async () => {
    const plain = openText(PLAN)
    // Markeerteksten met spaties en leestekens: kunnen niet toevallig in base64 voorkomen.
    const COMMENT = 'Markeer opmerking: vraag naar de school!'
    const BY = 'Markeer Begeleider, team Noord'
    const SUMMARY = 'Markeer samenvatting: domein toegevoegd.'
    const at = '2026-12-14T10:00:00.000Z'
    const comment = newComment({ nodeId: plain.plan.aspects[0].id, by: BY, at, text: COMMENT }, () => '00000000-0000-4000-8000-00000000c0de')
    const meta = withCollaboration(plain.meta, [{ by: BY, at, summary: SUMMARY }], [comment])
    const text = await encryptPlanText(serializePlan(plain.plan, meta), ZIN)

    for (const marker of [COMMENT, BY, SUMMARY]) expect(text).not.toContain(marker)
    const outer = JSON.parse(text) as { history: unknown[]; comments: unknown[]; lock: unknown }
    expect(outer.history).toEqual([])
    expect(outer.comments).toEqual([])
    expect(outer.lock).toBeNull()
    expect(ajvValidate.envelope(outer)).toBe(true)

    const opened = await openEncryptedText(text, ZIN)
    expect(commentsOf(opened.meta).map((c) => c.text)).toEqual([COMMENT])
    expect(historyOf(opened.meta).map((h) => [h.by, h.summary])).toEqual([[BY, SUMMARY]])
  }, 20_000)
})
