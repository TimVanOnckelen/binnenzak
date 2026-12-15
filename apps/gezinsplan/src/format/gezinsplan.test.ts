import { afterEach, describe, expect, it, vi } from 'vitest'
import { FormatError, isValidEnvelope, writeEnvelope, type Envelope } from '@binnenzak/core'
import { ajvPayloadValid, ajvValidate, fixture, fixtures, fixturesIn } from '../../../../packages/core/src/testkit'
import {
  CURRENT_SCHEMA_VERSION,
  formatErrorText,
  importDsl,
  importGpl,
  isValidPayloadV2,
  legacyPlanToEnvelope,
  migrate,
  newDocumentMeta,
  openBytes,
  openEnvelopeValue,
  openLegacyPlan,
  openText,
  planToEnvelope,
  serializePlan,
  type OpenedPlan,
} from './gezinsplan'
import { normalizePlan } from '../model'
import type { FamilyPlan } from '../types'

// Spec docs/specs/bestandsformaat.md §11. Elk geval verwijst naar zijn nummer.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const parse = (text: string) => JSON.parse(text) as Envelope

/** Deterministische id's voor tests (spec §4: injecteerbaar). */
const counterIds = () => {
  let n = 0
  return () => `ffffffff-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`
}
const NOW = () => new Date('2027-03-01T08:00:00.000Z')

/** Alle id's in een v2-payload, in volgorde. */
function allIds(payload: unknown): string[] {
  const p = payload as { familyMember: { id: string }; aspects: Record<string, unknown>[] }
  const out = [p.familyMember.id]
  const walk = (a: Record<string, unknown>) => {
    out.push(a.id as string)
    for (const d of a.details as Record<string, unknown>[]) {
      out.push(d.id as string)
      for (const s of (d.sections as { id: string }[] | undefined) ?? []) out.push(s.id)
    }
    for (const sub of (a.subAspects as Record<string, unknown>[] | undefined) ?? []) walk(sub)
  }
  p.aspects.forEach(walk)
  return out
}

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (e) {
    return e instanceof FormatError ? e.code : `geen FormatError: ${String(e)}`
  }
  return undefined
}

afterEach(() => vi.restoreAllMocks())

describe('§11.1 en §11.2 payloadschema: Ajv en de runtime-validatie zijn het eens', () => {
  const jsonFixtures = fixtures.filter((f) => f.name.endsWith('.binnenzak'))
  it.each(jsonFixtures.map((f) => [f.name, f] as const))('%s', (_, f) => {
    const env = parse(f.text)
    if (env.app !== 'gezinsplan' || env.encryption || !env.payload) return
    expect(isValidPayloadV2(env.payload)).toBe(ajvValidate.gezinsplanV2(env.payload))
  })

  it('ook op gemuteerde payloads', () => {
    const base = parse(fixture('geldig/plan-v2.binnenzak').text).payload as Record<string, unknown>
    const p = (f: (c: Record<string, unknown> & { familyMember: Record<string, unknown>; aspects: Record<string, unknown>[] }) => void) => {
      const c = structuredClone(base) as Parameters<typeof f>[0]
      f(c)
      return c
    }
    const variants: unknown[] = [
      p((c) => { c.familyMember.photo = 'data:image/svg+xml;base64,AAAA' }),
      p((c) => { c.familyMember.photo = 'DATA:IMAGE/PNG;base64,AAAA' }),
      p((c) => { c.familyMember.photo = 'data:image/jpg;base64,AA AA' }),
      p((c) => { c.familyMember.name = 1 }),
      p((c) => { delete c.familyMember.name }),
      p((c) => { c.aspects[0].color = '#fff' }),
      p((c) => { c.aspects[0].color = '#abcdeF' }),
      p((c) => { c.aspects[0].x = '1' }),
      p((c) => { c.aspects[0].subAspects = {} }),
      p((c) => { (c.aspects[0].details as Record<string, unknown>[])[0].startNewRow = 'nee' }),
      p((c) => { (c.aspects[0].details as unknown[])[0] = 'oude stringdetail' }),
      p((c) => { (c.aspects[1].details as Record<string, unknown>[])[0].sections = [{ id: 'x', title: '', content: '' }] }),
      p((c) => { delete (c as Record<string, unknown>).aspects }),
      p((c) => { c.aspects = {} as never }),
    ]
    for (const v of variants) expect(isValidPayloadV2(v), JSON.stringify(v).slice(0, 160)).toBe(ajvValidate.gezinsplanV2(v))
  })
})

describe('§11.3 migrate(1, payload) op elk oud bestand', () => {
  it.each(fixturesIn('oud').map((f) => [f.name, f] as const))('%s wordt een geldige v2 met unieke UUID\'s', (_, f) => {
    const env = parse(f.text)
    expect(ajvValidate.gezinsplanV1(env.payload)).toBe(true)
    const out = migrate(1, env.payload, counterIds())
    expect(ajvValidate.gezinsplanV2(out), JSON.stringify(ajvValidate.gezinsplanV2.errors)).toBe(true)
    const ids = allIds(out)
    expect(ids.every((id) => UUID.test(id))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
    // id, createdAt en updatedAt horen in de envelop, niet in de payload.
    for (const k of ['id', 'createdAt', 'updatedAt']) expect(out).not.toHaveProperty(k)
  })

  it('zet stringdetails om, vervangt ongeldige kleuren en houdt de eerste van dubbele id\'s', () => {
    const strings = migrate(1, parse(fixture('oud/stringdetails.binnenzak').text).payload, counterIds()) as { aspects: { details: unknown[] }[] }
    expect(strings.aspects[0].details[0]).toEqual({ id: expect.stringMatching(UUID), content: '<strong>Situatie:</strong> 2de jaar' })
    const colors = migrate(1, parse(fixture('oud/ongeldige-kleur.binnenzak').text).payload, counterIds()) as { aspects: { color: string }[] }
    expect(colors.aspects.map((a) => a.color)).toEqual(['#FF6B6B', '#FF6B6B'])
    const dupes = parse(fixture('oud/dubbele-ids.binnenzak').text).payload as { familyMember: { id: string } }
    const fixed = migrate(1, dupes, counterIds()) as { familyMember: { id: string }; aspects: { id: string }[] }
    expect(fixed.familyMember.id).toBe(dupes.familyMember.id)
    expect(fixed.aspects[0].id).not.toBe(dupes.familyMember.id)
  })

  it('vult een ontbrekende persoon aan en weigert een payload die geen object is', () => {
    expect(migrate(1, { aspects: [] }, counterIds())).toEqual({ aspects: [], familyMember: { id: expect.stringMatching(UUID), name: '' } })
    expect(codeOf(() => migrate(1, [], counterIds()))).toBe('ongeldig')
  })

  it('migreren is puur: de invoer verandert niet', () => {
    const payload = parse(fixture('oud/oude-ids.binnenzak').text).payload
    const before = structuredClone(payload)
    migrate(1, payload, counterIds())
    expect(payload).toEqual(before)
  })
})

describe('§11.4 migrate() is idempotent op een v2-payload', () => {
  // Versleutelde fixtures openen pas na de zin (versleuteling.md §5.5); die test format/versleuteling.test.ts.
  it.each(fixturesIn('geldig').filter((f) => f.name !== 'geldig/andere-app.binnenzak' && !f.name.startsWith('geldig/versleuteld')).map((f) => [f.name, f] as const))(
    '%s',
    (_, f) => {
      const payload = parse(f.text).payload
      expect(migrate(CURRENT_SCHEMA_VERSION, payload)).toBe(payload)
      // Ook de stap 1 -> 2 zelf verandert een geldige v2-payload niet.
      expect(migrate(1, payload, counterIds())).toEqual(payload)
    },
  )
  it('twee keer migreren geeft hetzelfde als één keer', () => {
    const once = migrate(1, parse(fixture('oud/oude-ids.binnenzak').text).payload, counterIds())
    expect(migrate(1, once, counterIds())).toEqual(once)
  })
})

/** Lezen en meteen terugschrijven, zoals de app bij "Bewaren als bestand". */
const roundTrip = (text: string, mutate?: (plan: FamilyPlan) => void) => {
  const opened = openText(text)
  if (mutate) mutate(opened.plan)
  return parse(serializePlan(opened.plan, opened.meta))
}

describe('§11.5 round-trip zonder wijziging', () => {
  it.each(['geldig/plan-v2.binnenzak', 'geldig/plan-v2-afbeelding.binnenzak', 'geldig/leeg-plan.binnenzak', 'geldig/onbekende-velden.binnenzak', 'geldig/history-200.binnenzak'])(
    '%s geeft dezelfde JSON terug, behalve updatedAt',
    (name) => {
      const original = fixture(name).text
      const out = serializePlan(openText(original).plan, openText(original).meta)
      // Zelfs de tekst is gelijk: zelfde volgorde, zelfde inspringing.
      expect(out).toBe(original)
    },
  )
})

describe('§11.6 onbekende velden blijven behouden na lezen, wijzigen en schrijven', () => {
  it('op envelop, payload, aspect, subaspect, detail, sectie, persoon, history en comment', () => {
    const written = roundTrip(fixture('geldig/onbekende-velden.binnenzak').text, (plan) => {
      plan.familyMember.name = 'Sam gewijzigd'
      plan.aspects[0].details[0].content = '<p>Gewijzigd</p>'
      plan.aspects.push({ id: crypto.randomUUID(), title: 'Nieuw', color: '#4ECDC4', details: [] })
    })
    const p = written.payload as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(written.toekomstVeld).toEqual({ niveau: 'envelop' })
    expect(p.toekomstVeld).toEqual({ niveau: 'payload' })
    expect(p.familyMember.toekomstVeld).toBe('persoon')
    expect(p.aspects[0].toekomstVeld).toBe('aspect')
    expect(p.aspects[0].subAspects[0].toekomstVeld).toBe('subaspect')
    expect(p.aspects[0].details[0].toekomstVeld).toEqual(['detail'])
    expect(p.aspects[1].details[0].sections[0].toekomstVeld).toBe(42)
    expect(written.history[0]).toMatchObject({ toekomstVeld: 'history' })
    expect(written.comments[0]).toMatchObject({ toekomstVeld: true })
    expect(p.familyMember.name).toBe('Sam gewijzigd')
    expect(ajvValidate.envelope(written)).toBe(true)
    expect(ajvValidate.gezinsplanV2(written.payload)).toBe(true)
    // Onbekende velden komen na de bekende (spec §2.2).
    expect(Object.keys(written).slice(-1)).toEqual(['toekomstVeld'])
    expect(Object.keys(p.aspects[0]).at(-1)).toBe('toekomstVeld')
  })

  it('ook onbekende payloadvelden met de naam id, createdAt of updatedAt', () => {
    const env = parse(fixture('geldig/leeg-plan.binnenzak').text)
    const payload = { ...(env.payload as object), id: 'van-een-latere-versie', updatedAt: 7 }
    const opened = openEnvelopeValue({ ...env, payload })
    expect(opened.plan.id).toBe(env.id)
    const written = parse(serializePlan(opened.plan, opened.meta))
    expect(written.payload).toMatchObject({ id: 'van-een-latere-versie', updatedAt: 7 })
    expect(written.id).toBe(env.id)
  })
})

describe('§11.7 schemaVersion 99 opent alleen-lezen', () => {
  it('readOnly, zonder migratie, en de payload blijft ongewijzigd', () => {
    const text = fixture('toekomst/schema-99.binnenzak').text
    const env = parse(text)
    const opened = openText(text)
    expect(opened.readOnly).toBe(true)
    expect(opened.migratedFrom).toBeNull()
    expect(opened.plan.familyMember.name).toBe('Sam')
    // Het origineel is niet aangeraakt (de normalisatie werkt op een kopie).
    expect(parse(text)).toEqual(env)
  })
})

describe('§11.8 foutcodes zonder inhoud', () => {
  const MARK = 'markeer-4c1d'
  /** Een envelop met de markeertekst in elk veld. */
  const marked = (over: Record<string, unknown>) => ({
    formatVersion: 1,
    app: 'gezinsplan',
    schemaVersion: 2,
    kind: 'document',
    id: '00000000-0000-4000-8000-000000000001',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
    lock: null,
    history: [{ by: MARK, at: '2026-12-14T10:00:00.000Z', summary: MARK }],
    comments: [],
    encryption: null,
    [MARK]: MARK,
    payload: { familyMember: { id: '00000000-0000-4000-8000-000000000002', name: MARK }, aspects: [{ id: MARK, title: MARK, color: MARK, details: [MARK] }], [MARK]: MARK },
    ...over,
  })
  const cases: [string, string][] = [
    ['nieuwere-envelop', JSON.stringify(marked({ formatVersion: 2 }))],
    ['andere-app', JSON.stringify(marked({ app: MARK }))],
    // ADR-0012: naast een ciphertext is history leeg; anders is het bestand `ongeldig` (zie hieronder).
    ['versleuteld', JSON.stringify(marked({ history: [], encryption: { alg: MARK, kdf: MARK, params: { [MARK]: MARK }, iv: 'AAAA', keyRef: MARK }, payload: 'AAAA' }))],
    ['ongeldig', JSON.stringify(marked({ encryption: { alg: MARK, kdf: MARK, params: { [MARK]: MARK }, iv: 'AAAA', keyRef: MARK }, payload: 'AAAA' }))],
    ['geen-json', `{"${MARK}": "${MARK}"`],
    ['geen-envelop', JSON.stringify({ [MARK]: MARK })],
    ['ongeldig', JSON.stringify(marked({ kind: MARK }))],
    ['ongeldig', JSON.stringify(marked({ schemaVersion: 2 }))],
  ]

  it.each(cases)('%s', (code, text) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let error: unknown
    try {
      openText(text)
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(FormatError)
    const err = error as FormatError
    expect(err.code).toBe(code)
    const everything = `${err.message} ${err.stack} ${JSON.stringify(err)} ${formatErrorText(err.code)} ${JSON.stringify(log.mock.calls)} ${JSON.stringify(warn.mock.calls)}`
    expect(everything).not.toContain(MARK)
  })

  it('te-groot, als bytes', () => {
    expect(codeOf(() => openBytes(new Uint8Array(30_000_001)))).toBe('te-groot')
  })

  it('elke code heeft een vaste tekst', () => {
    for (const text of (['te-groot','geen-json','geen-envelop','nieuwere-envelop','andere-app','versleuteld','ongeldig','nieuwere-payload'] as const).map(formatErrorText)) expect(text.length).toBeGreaterThan(10)
  })
})

describe('§11.10 een sjabloon openen', () => {
  it('geeft een nieuw document met een nieuwe id en lege history, comments en lock', () => {
    const tpl = parse(fixture('geldig/sjabloon.binnenzak').text)
    const opened = openText(fixture('geldig/sjabloon.binnenzak').text, { newId: counterIds(), now: NOW })
    expect(opened.fromTemplate).toBe(true)
    expect(opened.plan.id).not.toBe(tpl.id)
    const written = parse(serializePlan(opened.plan, opened.meta))
    expect(written).toMatchObject({ kind: 'document', lock: null, history: [], comments: [], createdAt: NOW().toISOString() })
    expect(written.id).toBe(opened.plan.id)
  })
})

describe('§11.12 import van .gpl, DSL en het oude localStorage-plan', () => {
  const check = (opened: OpenedPlan) => {
    const written = parse(serializePlan(opened.plan, opened.meta))
    expect(ajvValidate.envelope(written)).toBe(true)
    expect(ajvValidate.gezinsplanV2(written.payload), JSON.stringify(ajvValidate.gezinsplanV2.errors)).toBe(true)
    expect(written.schemaVersion).toBe(2)
    return written
  }

  it('autosave.json', () => {
    const opened = openLegacyPlan(JSON.parse(fixture('import/autosave.json').text))
    expect(opened.migratedFrom).toBe(1)
    const written = check(opened)
    // De data komen uit het oude plan; de id was geen UUID en is dus nieuw.
    expect(written.createdAt).toBe('2026-12-14T10:00:00.000Z')
    expect(written.id).not.toBe('1734170000000')
    expect(opened.plan.aspects[0].details.map((d) => d.content)).toEqual(['<p><strong>Situatie:</strong> 2de jaar</p>', '<p>Oude stringdetail</p>'])
  })

  it('plan.gpl, ook via openText (de inhoud beslist, niet de extensie)', () => {
    const a = check(importGpl(fixture('import/plan.gpl').text))
    const b = check(openText(`\n ${fixture('import/plan.gpl').text}`))
    expect((b.payload as { familyMember: { name: string } }).familyMember.name).toBe('Sam')
    expect(a.createdAt).toBe(b.createdAt)
  })

  it('plan.dsl.txt', () => {
    const written = check(importDsl(fixture('import/plan.dsl.txt').text))
    const p = written.payload as { familyMember: { name: string }; aspects: { title: string; subAspects?: unknown[] }[] }
    expect(p.familyMember.name).toBe('Sam')
    expect(p.aspects.map((a) => a.title)).toEqual(['School / Werk', 'Gezin & Vrienden'])
    expect(p.aspects[0].subAspects).toHaveLength(1)
  })

  it('een ongeldig .gpl geeft geen-json', () => {
    expect(codeOf(() => importGpl('dit is geen base64!'))).toBe('geen-json')
    expect(codeOf(() => importGpl(btoa('[1,2]')))).toBe('geen-json')
    expect(codeOf(() => openText('null'))).toBe('geen-json')
  })

  it('legacyPlanToEnvelope neemt een geldige UUID en geldige data over', () => {
    const env = legacyPlanToEnvelope({ id: '00000000-0000-4000-8000-000000000009', createdAt: new Date(0), updatedAt: 'gisteren', aspects: [] }, { now: NOW })
    expect(env).toMatchObject({ id: '00000000-0000-4000-8000-000000000009', createdAt: '1970-01-01T00:00:00.000Z', updatedAt: NOW().toISOString(), schemaVersion: 1 })
    expect(isValidEnvelope(env)).toBe(true)
  })
})

describe('§11.13 de sanitizer bij lezen en bij schrijven', () => {
  const XSS = '<p>ok</p><img src="https://tracker.example/p.png"><a href="javascript:alert(1)">klik</a><img src=x onerror="window.__pwned=1">'

  it('bij lezen: externe afbeeldingen, javascript:-links en een externe foto verdwijnen, met melding', () => {
    const env = parse(fixture('geldig/plan-v2.binnenzak').text)
    const payload = structuredClone(env.payload) as { familyMember: Record<string, unknown>; aspects: { details: { content: string }[] }[] }
    payload.familyMember.photo = 'https://tracker.example/foto.jpg'
    payload.aspects[0].details[0].content = XSS
    const opened = openEnvelopeValue({ ...env, payload })
    // De foto, de externe afbeelding en <img src=x> (geen data-URL).
    expect(opened.removedImages).toBe(3)
    const json = JSON.stringify(opened.plan)
    expect(json).not.toMatch(/tracker\.example|javascript:|onerror/)
  })

  it('externe-foto.binnenzak faalt op het schema, maar opent zonder de foto', () => {
    const opened = openText(fixture('ongeldig/externe-foto.binnenzak').text)
    expect(opened.plan.familyMember.photo).toBeUndefined()
    expect(opened.removedImages).toBe(1)
  })

  it('bij schrijven: ook als de state toch vervuild is, bevat het bestand geen http(s) in een src', () => {
    const opened = openText(fixture('geldig/plan-v2.binnenzak').text)
    opened.plan.aspects[0].details[0].content = XSS
    opened.plan.familyMember.photo = 'https://tracker.example/foto.jpg'
    const text = serializePlan(opened.plan, opened.meta)
    expect(text).not.toMatch(/src=\\?"https?:/i)
    expect(text).not.toMatch(/tracker\.example|javascript:|onerror/)
    expect(text).toContain('<p>ok</p>')
  })

  it('de schrijver weigert een plan dat zonder sanitizer ongeldig is in plaats van het weg te schrijven', () => {
    const opened = openText(fixture('geldig/plan-v2.binnenzak').text)
    opened.plan.aspects[0].color = 'url(https://tracker.example/c)'
    expect(codeOf(() => serializePlan(opened.plan, opened.meta, { sanitize: false }))).toBe('ongeldig')
    expect(serializePlan(opened.plan, opened.meta)).not.toContain('tracker.example')
  })
})

describe('§11.14 __proto__ in de payload', () => {
  it('verandert Object.prototype niet, op geen enkel niveau', () => {
    const env = parse(fixture('geldig/plan-v2.binnenzak').text)
    const text = JSON.stringify(env)
      .replace('"payload":{', '"payload":{"__proto__":{"polluted":"payload"},')
      .replace('"familyMember":{', '"familyMember":{"__proto__":{"polluted":"persoon"},')
      .replace('"details":[{', '"details":[{"__proto__":{"polluted":"detail"},"constructor":{"prototype":{"polluted":"c"}},')
      .replace('{"id":', '{"__proto__":{"polluted":"envelop"},"id":')
    const opened = openText(text)
    const written = serializePlan(opened.plan, opened.meta)
    openText(written)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(opened.plan)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(opened.plan.familyMember)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(opened.plan.aspects[0].details[0])).toBe(Object.prototype)
  })

  it('proto-sleutels.binnenzak: de persoon achter __proto__ telt niet mee, dus het bestand is ongeldig', () => {
    expect(codeOf(() => openText(fixture('ongeldig/proto-sleutels.binnenzak').text))).toBe('ongeldig')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('planToEnvelope', () => {
  it('een nieuw plan wordt een geldige envelop', () => {
    const plan = normalizePlan({ id: 'x', familyMember: { id: 'm', name: '' }, aspects: [], createdAt: new Date(0), updatedAt: new Date(0) })
    const env = planToEnvelope(plan, newDocumentMeta())
    expect(isValidEnvelope(env)).toBe(true)
    expect(ajvValidate.gezinsplanV2(env.payload)).toBe(true)
    expect(writeEnvelope(env).endsWith('\n')).toBe(true)
    expect(ajvPayloadValid(env)).toBe(true)
  })
})
