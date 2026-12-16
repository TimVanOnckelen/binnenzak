import { describe, expect, it } from 'vitest'
import {
  FormatError,
  HISTORY_LIMIT,
  MIME_TYPE,
  READ_MAX_BYTES,
  capHistory,
  decodeFileBytes,
  fromTemplate,
  isValidEnvelope,
  newEnvelope,
  parseJsonText,
  readEnvelope,
  writeEnvelope,
  type Envelope,
  type HistoryEntry,
} from './envelope'
import { runMigrations, type MigrationStep } from './migrate'
import { ajvPayloadValid, ajvValidate, fixture, fixtures, fixturesIn } from './testkit'

// Spec docs/specs/bestandsformaat.md §11. Elk geval verwijst naar zijn nummer.

const parse = (text: string) => JSON.parse(text) as Envelope

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (e) {
    return e instanceof FormatError ? e.code : `geen FormatError: ${String(e)}`
  }
  return undefined
}

describe('§11.1 schema tegen de fixtures (Ajv, alleen in tests)', () => {
  it('er zijn fixtures in elke groep', () => {
    for (const g of ['geldig', 'oud', 'import', 'toekomst', 'ongeldig'] as const) expect(fixturesIn(g).length, g).toBeGreaterThan(0)
  })

  it.each(fixturesIn('geldig').map((f) => [f.name, f] as const))('%s valideert tegen de envelop', (_, f) => {
    expect(ajvValidate.envelope(parse(f.text)), JSON.stringify(ajvValidate.envelope.errors)).toBe(true)
  })

  it.each([...fixturesIn('geldig'), ...fixturesIn('oud')].map((f) => [f.name, f] as const))(
    '%s valideert tegen het payloadschema van haar app en versie',
    (_, f) => {
      const verdict = ajvPayloadValid(parse(f.text))
      // Geen schema: een andere app of een versleutelde payload. Die tellen niet mee.
      if (verdict !== null) expect(verdict).toBe(true)
    },
  )

  // Oud = een schemaVersion 1 of 2. Een v3-bestand (vóór #158) staat bij geldig: het is de vorige
  // versie, en het opent zonder verlies (migratie 3 -> 4 is de identiteit).
  it.each(fixturesIn('oud').map((f) => [f.name, f] as const))('%s is een geldige envelop met schemaVersion 1 of 2', (_, f) => {
    const env = parse(f.text)
    expect(ajvValidate.envelope(env)).toBe(true)
    expect([1, 2]).toContain(env.schemaVersion)
  })

  it.each(fixturesIn('ongeldig').map((f) => [f.name, f] as const))('%s faalt op de envelop of op de payload', (_, f) => {
    const env = parse(f.text)
    expect(ajvValidate.envelope(env) && ajvPayloadValid(env) !== false).toBe(false)
  })

  it('formatVersion 2 valideert niet tegen het schema van versie 1', () => {
    expect(ajvValidate.envelope(parse(fixture('toekomst/format-2.binnenzak').text))).toBe(false)
  })
})

describe('§11.2 de runtime-validatie is het eens met Ajv', () => {
  const jsonFixtures = fixtures.filter((f) => f.name.endsWith('.binnenzak'))
  it.each(jsonFixtures.map((f) => [f.name, f] as const))('%s', (_, f) => {
    const env = parse(f.text)
    expect(isValidEnvelope(env)).toBe(ajvValidate.envelope(env))
  })

  it('ook op gemuteerde enveloppen (elk veld fout)', () => {
    const base = parse(fixture('geldig/plan-v2.binnenzak').text)
    const variants: unknown[] = [
      null, [], 'x', 1,
      { ...base, formatVersion: 1.5 }, { ...base, formatVersion: '1' },
      { ...base, app: 'Gezinsplan' }, { ...base, app: 'a'.repeat(33) }, { ...base, app: 'a'.repeat(32) },
      { ...base, schemaVersion: 0 }, { ...base, schemaVersion: 2.5 }, { ...base, schemaVersion: '2' },
      { ...base, id: base.id.toUpperCase() }, { ...base, updatedAt: '2026-12-14T10:00:00+01:00' },
      { ...base, createdAt: '2026-12-14T10:00:00.1234Z' }, { ...base, createdAt: '2026-12-14T10:00:00Z' },
      { ...base, lock: { by: null, at: base.createdAt } }, { ...base, lock: { by: 1, at: base.createdAt, expiresAt: base.createdAt } },
      { ...base, lock: { by: 'x', at: base.createdAt, expiresAt: base.createdAt } }, { ...base, lock: 'x' },
      { ...base, history: {} }, { ...base, history: [{ by: null, at: base.createdAt, summary: 'x'.repeat(500) }] },
      { ...base, history: [{ by: null, at: base.createdAt, summary: 'x'.repeat(501) }] },
      // 500 emoji: 500 codepunten maar 1000 UTF-16-eenheden. JSON Schema telt codepunten.
      { ...base, history: [{ by: null, at: base.createdAt, summary: '😀'.repeat(500) }] },
      { ...base, comments: [{ id: base.id, nodeId: base.id, by: null, at: base.createdAt, text: '', resolved: 'nee' }] },
      { ...base, comments: [{ id: base.id, nodeId: 'x', by: null, at: base.createdAt, text: '', resolved: true }] },
      { ...base, encryption: { alg: 'AES-GCM', kdf: null, params: [], iv: 'AA==', keyRef: null }, payload: 'AA==' },
      { ...base, encryption: { alg: 'AES-GCM', kdf: null, params: {}, iv: 'A A', keyRef: null }, payload: 'AA==' },
      { ...base, encryption: { alg: 'AES-GCM', kdf: null, params: {}, iv: 'AA==', keyRef: null }, payload: 'AA==' },
      { ...base, payload: [] }, { ...base, payload: 'tekst' }, { ...base, payload: null },
      { ...base, kind: 'template' },
    ]
    for (const v of variants) expect(isValidEnvelope(v), JSON.stringify(v).slice(0, 120)).toBe(ajvValidate.envelope(v))
  })
})

describe('readEnvelope: foutcodes (§7, §11.8)', () => {
  const read = (name: string) => () => readEnvelope(parseJsonText(fixture(name).text), 'gezinsplan')

  it('leest een geldig bestand', () => {
    expect(read('geldig/plan-v2.binnenzak')().app).toBe('gezinsplan')
  })
  it('formatVersion 2 geeft nieuwere-envelop', () => expect(codeOf(read('toekomst/format-2.binnenzak'))).toBe('nieuwere-envelop'))
  it('een andere app geeft andere-app', () => expect(codeOf(read('geldig/andere-app.binnenzak'))).toBe('andere-app'))
  it('een versleuteld bestand geeft versleuteld', () => expect(codeOf(read('geldig/versleuteld.binnenzak'))).toBe('versleuteld'))
  it('ongeldige enveloppen geven ongeldig', () => {
    for (const n of ['zonder-id', 'id-geen-uuid', 'foute-datum', 'kind-onbekend', 'versleuteld-met-object']) {
      expect(codeOf(read(`ongeldig/${n}.binnenzak`)), n).toBe('ongeldig')
    }
  })
  it('geen JSON geeft geen-json, JSON zonder envelop geeft geen-envelop', () => {
    expect(codeOf(() => parseJsonText('{"formatVersion": 1,'))).toBe('geen-json')
    expect(codeOf(() => readEnvelope([1], 'gezinsplan'))).toBe('geen-envelop')
    expect(codeOf(() => readEnvelope({ aspects: [] }, 'gezinsplan'))).toBe('geen-envelop')
    expect(codeOf(() => readEnvelope({ formatVersion: '1' }, 'gezinsplan'))).toBe('geen-envelop')
  })
  it('een te groot bestand geeft te-groot, als tekst en als bytes', () => {
    expect(codeOf(() => parseJsonText(' '.repeat(READ_MAX_BYTES + 1)))).toBe('te-groot')
    expect(codeOf(() => decodeFileBytes(new Uint8Array(READ_MAX_BYTES + 1)))).toBe('te-groot')
  })
  it('ongeldige UTF-8 geeft geen-json, een BOM wordt genegeerd', () => {
    expect(codeOf(() => decodeFileBytes(new Uint8Array([0x7b, 0xff, 0x7d])))).toBe('geen-json')
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(fixture('geldig/leeg-plan.binnenzak').text)])
    expect(readEnvelope(parseJsonText(decodeFileBytes(withBom)), 'gezinsplan').app).toBe('gezinsplan')
    expect(readEnvelope(parseJsonText(`\uFEFF${fixture('geldig/leeg-plan.binnenzak').text}`), 'gezinsplan').kind).toBe('document')
  })
  it('history met 201 regels faalt op het schema, maar de lezer opent het toch', () => {
    const env = read('ongeldig/history-201.binnenzak')()
    expect(env.history).toHaveLength(201)
  })
  it('vult ontbrekende optionele velden aan', () => {
    const base = parse(fixture('geldig/leeg-plan.binnenzak').text)
    const { lock: _l, history: _h, comments: _c, encryption: _e, ...minimal } = base
    void [_l, _h, _c, _e]
    const env = readEnvelope(minimal, 'gezinsplan')
    expect([env.lock, env.history, env.comments, env.encryption]).toEqual([null, [], [], null])
  })

  it('de fout bevat geen enkele waarde uit het bestand, alleen de code', () => {
    const MARK = 'MARKEERTEKST-7f3a'
    const hostile = {
      formatVersion: 1, app: `x${MARK.toLowerCase()}`.slice(0, 30), schemaVersion: 1, kind: MARK, id: MARK,
      createdAt: MARK, updatedAt: MARK, payload: { [MARK]: MARK },
    }
    for (const value of [hostile, { formatVersion: 9, [MARK]: MARK }, { ...hostile, kind: 'document' }]) {
      try {
        readEnvelope(value, 'gezinsplan')
        expect.unreachable()
      } catch (e) {
        const err = e as FormatError
        expect(`${err.message} ${err.name} ${err.code} ${err.stack ?? ''} ${JSON.stringify(err)}`).not.toContain(MARK)
        expect(err.message.toLowerCase()).not.toContain(MARK.toLowerCase())
      }
    }
  })
})

describe('§11.9 history begrensd tot 200', () => {
  const lines = (n: number): HistoryEntry[] =>
    Array.from({ length: n }, (_, i) => ({ by: 'Voorbeeld Begeleider', at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), summary: `Geheime wijziging ${i}` }))

  it('205 regels worden 200, met één samenvattingsregel zonder inhoud', () => {
    const capped = capHistory(lines(205))
    expect(capped).toHaveLength(HISTORY_LIMIT)
    expect(capped[0]).toEqual({ by: null, at: lines(205)[0].at, summary: '6 oudere wijzigingen samengevat' })
    expect(capped[1].summary).toBe('Geheime wijziging 6')
    expect(capped[199].summary).toBe('Geheime wijziging 204')
  })
  it('een eerdere samenvatting telt mee', () => {
    const again = capHistory([...capHistory(lines(205)), ...lines(3)])
    expect(again).toHaveLength(200)
    expect(again[0].summary).toBe('9 oudere wijzigingen samengevat')
  })
  it('200 of minder blijft ongewijzigd', () => {
    expect(capHistory(lines(200))).toEqual(lines(200))
  })
  it('de schrijver begrenst bij bewaren', () => {
    const env = parse(fixture('ongeldig/history-201.binnenzak').text)
    const written = parse(writeEnvelope(env))
    expect(written.history).toHaveLength(200)
    expect(ajvValidate.envelope(written)).toBe(true)
  })
})

describe('§11.10 sjabloon wordt een nieuw document', () => {
  it('nieuwe id, kind document, lege history, comments en lock; payload en onbekende velden blijven', () => {
    const tpl = { ...parse(fixture('geldig/sjabloon.binnenzak').text), toekomstVeld: 1 }
    const doc = fromTemplate(tpl, '2027-01-01T00:00:00.000Z', () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    expect(doc).toMatchObject({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', kind: 'document', lock: null, history: [], comments: [], toekomstVeld: 1 })
    expect(doc.createdAt).toBe('2027-01-01T00:00:00.000Z')
    expect(doc.payload).toEqual(tpl.payload)
    expect(tpl.kind).toBe('template')
  })
})

describe('§11.15 de schrijver', () => {
  it('schrijft geldige JSON zonder BOM, met één \\n op het einde, met 2 spaties', () => {
    const text = writeEnvelope(parse(fixture('geldig/plan-v2.binnenzak').text))
    expect(text.charCodeAt(0)).not.toBe(0xfeff)
    expect(text.endsWith('}\n')).toBe(true)
    expect(text.endsWith('\n\n')).toBe(false)
    expect(text.split('\n')[1]).toBe('  "formatVersion": 1,')
    expect(() => JSON.parse(text)).not.toThrow()
  })
  it('het MIME-type is application/vnd.binnenzak+json', () => expect(MIME_TYPE).toBe('application/vnd.binnenzak+json'))
  it('schrijft alle velden, bekende eerst in vaste volgorde, onbekende erna in leesvolgorde', () => {
    const env = { toekomstB: 1, ...newEnvelope({ app: 'gezinsplan', schemaVersion: 2, id: '00000000-0000-4000-8000-000000000001', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', payload: {} }), toekomstA: 2 } as Envelope
    const keys = Object.keys(JSON.parse(writeEnvelope(env)))
    expect(keys).toEqual(['formatVersion', 'app', 'schemaVersion', 'kind', 'id', 'createdAt', 'updatedAt', 'lock', 'history', 'comments', 'encryption', 'payload', 'toekomstB', 'toekomstA'])
  })
  it('round-trip zonder wijziging geeft dezelfde tekst', () => {
    for (const f of [...fixturesIn('geldig'), ...fixturesIn('oud')]) {
      expect(writeEnvelope(parse(f.text)), f.name).toBe(f.text)
    }
  })
  it('weigert een ongeldige envelop te schrijven', () => {
    expect(codeOf(() => writeEnvelope({ ...parse(fixture('geldig/plan-v2.binnenzak').text), id: 'x' }))).toBe('ongeldig')
  })
})

describe('§11.14 __proto__ verandert het prototype niet', () => {
  it('lezen en schrijven van een bestand met __proto__- en constructor-sleutels', () => {
    const env = parseJsonText(fixture('ongeldig/proto-sleutels.binnenzak').text) as Record<string, unknown>
    // De persoon staat alleen "achter" __proto__: dat is geen veld van het bestand.
    expect(isValidEnvelope(env)).toBe(true)
    expect(ajvValidate.envelope(env)).toBe(true)
    expect(ajvPayloadValid(env)).toBe(false)
    const read = readEnvelope(env, 'gezinsplan')
    const text = writeEnvelope(read)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(read.payload)).toBe(Object.prototype)
    // De sleutels zelf reizen mee als gewone onbekende velden.
    expect(text).toContain('"__proto__"')
    expect(Object.getPrototypeOf(JSON.parse(text))).toBe(Object.prototype)
  })
})

describe('runMigrations', () => {
  const steps = new Map<number, MigrationStep>([
    [1, (p) => ({ ...(p as object), v2: true })],
    [2, (p) => ({ ...(p as object), v3: true })],
  ])
  const ctx = { newId: () => 'x' }
  it('voert de stappen na elkaar uit', () => expect(runMigrations(steps, 1, 3, {}, ctx)).toEqual({ v2: true, v3: true }))
  it('is een no-op op de huidige versie', () => {
    const p = { a: 1 }
    expect(runMigrations(steps, 3, 3, p, ctx)).toBe(p)
  })
  it('weigert een onbekende of hogere versie', () => {
    expect(codeOf(() => runMigrations(steps, 0, 3, {}, ctx))).toBe('ongeldig')
    expect(codeOf(() => runMigrations(steps, 4, 3, {}, ctx))).toBe('nieuwere-payload')
    expect(codeOf(() => runMigrations(new Map(), 1, 2, {}, ctx))).toBe('ongeldig')
  })
})
