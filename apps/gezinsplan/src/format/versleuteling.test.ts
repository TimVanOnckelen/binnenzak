import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { CRYPTO_ERROR_CODES, CryptoError, FormatError, createKeySource, createKeyStore, newComment } from '@binnenzak/core'
import { createEncryptedStore, createMemoryConnector, type MemoryData } from '@binnenzak/connectors'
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
import { setPositionIn } from '../positions'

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

describe('posities in een versleuteld bestand (spec mindmap-bewerken.md §4, §15.1 punt 9)', () => {
  /**
   * De JSON-vorm van de herkenbare positie, met en zonder spatie. Waarom niet het losse getal:
   * `4321` kan toevallig in base64 staan, `"x": 4321` nooit (base64 kent geen `"`, `:` of spatie).
   */
  const PATTERNS = ['"x": 4321', '"x":4321', '"y": -1234', '"y":-1234']

  const planWithPosition = () => {
    const plain = openText(fixture('geldig/plan-v4.binnenzak').text)
    expect(setPositionIn(plain.plan, plain.plan.aspects[0].id, 4321, -1234)).toBe(true)
    const text = serializePlan(plain.plan, plain.meta)
    // Tegenproef: in het klare bestand staat de positie wel leesbaar.
    expect(PATTERNS.some((m) => text.includes(m))).toBe(true)
    return { plain, text }
  }

  it('de versleutelde export bevat de coördinaten nergens leesbaar, en na openen staan ze er terug', async () => {
    const { plain, text } = planWithPosition()
    const encrypted = await encryptPlanText(text, ZIN)
    for (const m of PATTERNS) expect(encrypted).not.toContain(m)
    // Ook niets in de leesbare envelop: geen vlag of veld over de schikking.
    const outer = JSON.parse(encrypted) as Record<string, unknown>
    expect(typeof outer.payload).toBe('string')
    expect(JSON.stringify({ ...outer, payload: '' })).not.toMatch(/"x"|"y"|positie|schikking/i)
    const opened = await openEncryptedText(encrypted, ZIN)
    expect(opened.plan.aspects[0]).toMatchObject({ x: 4321, y: -1234 })
    expect(opened.plan).toEqual(plain.plan)
  }, 20_000)

  it('het lokale record (toestelsleutel, laag 1) bevat de coördinaten niet leesbaar', async () => {
    const { text } = planWithPosition()
    const data: MemoryData = { documents: new Map(), backups: [], meta: new Map() }
    const keys = createKeyStore({ app: 'gezinsplan', indexedDB: new IDBFactory() })
    const store = createEncryptedStore(createMemoryConnector({ data }), { app: 'gezinsplan', keys: createKeySource(keys) })
    const ref = await store.save(text, { id: openText(text).plan.id, name: 'gezinsplan' })
    // De ruwe tekst van elk record, niet JSON.stringify ervan: dat zou de aanhalingstekens
    // escapen en de zoektocht altijd laten slagen.
    const raw = [...data.documents.values()].map((d) => d.text).join('\n')
    expect(raw.length).toBeGreaterThan(100)
    for (const m of PATTERNS) expect(raw).not.toContain(m)
    // Langs de wrapper komt de tekst ongewijzigd terug.
    expect((await store.open(ref)).text).toBe(text)
    keys.close()
  }, 20_000)
})

describe('de weergave in een versleuteld bestand (#158, B-56, ADR-0012, ADR-0016)', () => {
  /** JSON-vormen die nooit in base64 kunnen staan (base64 kent geen `"`, `:` of spatie). */
  const PATTERNS = ['"view"', '"kaarten"', 'view":', '"weergave']

  const planWithView = () => {
    const plain = openText(fixture('geldig/plan-v4.binnenzak').text)
    plain.plan.view = 'kaarten'
    const text = serializePlan(plain.plan, plain.meta)
    // Tegenproef: in het klare bestand staat de weergave wel leesbaar.
    expect(text).toContain('"view": "kaarten"')
    return { plain, text }
  }

  it('T9: de versleutelde export bevat de weergave nergens leesbaar, en na openen staat ze er terug', async () => {
    const { plain, text } = planWithView()
    const encrypted = await encryptPlanText(text, ZIN)
    for (const m of PATTERNS) expect(encrypted).not.toContain(m)
    const outer = JSON.parse(encrypted) as Record<string, unknown>
    expect(typeof outer.payload).toBe('string')
    expect(Object.keys(outer)).not.toContain('view')
    expect(JSON.stringify({ ...outer, payload: '' })).not.toMatch(/view|kaarten|weergave/i)
    const opened = await openEncryptedText(encrypted, ZIN)
    expect(opened.plan.view).toBe('kaarten')
    expect(opened.plan).toEqual(plain.plan)
  }, 20_000)

  it('T9: een veld view naast de ciphertext komt niet in het plan; alleen de ciphertext telt', async () => {
    const { text } = planWithView()
    const outer = JSON.parse(await encryptPlanText(text, ZIN)) as Record<string, unknown>
    const tampered = JSON.stringify({ ...outer, view: 'tabel' })
    let opened: Awaited<ReturnType<typeof openEncryptedText>> | undefined
    try {
      opened = await openEncryptedText(tampered, ZIN)
    } catch (e) {
      // Weigeren is ook goed: dan komt er zeker niets van buiten de ciphertext in het plan.
      expect(e).toBeInstanceOf(Error)
    }
    if (opened) expect(opened.plan.view).toBe('kaarten')
  }, 20_000)

  it('T9: het lokale record (toestelsleutel, laag 1) bevat de weergave niet leesbaar', async () => {
    const { text } = planWithView()
    const data: MemoryData = { documents: new Map(), backups: [], meta: new Map() }
    const keys = createKeyStore({ app: 'gezinsplan', indexedDB: new IDBFactory() })
    const store = createEncryptedStore(createMemoryConnector({ data }), { app: 'gezinsplan', keys: createKeySource(keys) })
    const ref = await store.save(text, { id: openText(text).plan.id, name: 'gezinsplan' })
    const raw = [...data.documents.values()].map((d) => `${d.text} ${d.name}`).join('\n')
    expect(raw.length).toBeGreaterThan(100)
    for (const m of PATTERNS) expect(raw).not.toContain(m)
    expect(openText((await store.open(ref)).text).plan.view).toBe('kaarten')
    keys.close()
  }, 20_000)
})
