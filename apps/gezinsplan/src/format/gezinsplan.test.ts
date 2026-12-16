import { afterEach, describe, expect, it, vi } from 'vitest'
import { FormatError, isValidEnvelope, runMigrations, writeEnvelope, type Envelope } from '@binnenzak/core'
import { ajvPayloadValid, ajvValidate, fixture, fixtures, fixturesIn } from '../../../../packages/core/src/testkit'
import {
  CURRENT_SCHEMA_VERSION,
  formatErrorText,
  importDsl,
  importGpl,
  isValidPayloadV2,
  isValidPayloadV3,
  isValidPayloadV4,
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
import { setPositionIn } from '../positions'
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

/** Alle `x`- en `y`-velden van aspecten, op elk niveau (spec mindmap-bewerken.md §3.2). */
function positionKeys(payload: unknown): string[] {
  const out: string[] = []
  const walk = (a: Record<string, unknown>, path: string) => {
    for (const k of ['x', 'y']) if (Object.prototype.hasOwnProperty.call(a, k)) out.push(`${path}.${k}`)
    ;((a.subAspects as Record<string, unknown>[] | undefined) ?? []).forEach((s, i) => walk(s, `${path}.subAspects[${i}]`))
  }
  ;((payload as { aspects: Record<string, unknown>[] }).aspects ?? []).forEach((a, i) => walk(a, `aspects[${i}]`))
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
    // Elke versie tegen elke fixture: zo vergelijkt de test ook een v3-payload met het v2-schema.
    expect(isValidPayloadV2(env.payload)).toBe(ajvValidate.gezinsplanV2(env.payload))
    expect(isValidPayloadV3(env.payload)).toBe(ajvValidate.gezinsplanV3(env.payload))
    expect(isValidPayloadV4(env.payload)).toBe(ajvValidate.gezinsplanV4(env.payload))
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
    for (const v of variants) {
      expect(isValidPayloadV2(v), JSON.stringify(v).slice(0, 160)).toBe(ajvValidate.gezinsplanV2(v))
      expect(isValidPayloadV3(v), JSON.stringify(v).slice(0, 160)).toBe(ajvValidate.gezinsplanV3(v))
      expect(isValidPayloadV4(v), JSON.stringify(v).slice(0, 160)).toBe(ajvValidate.gezinsplanV4(v))
    }
  })

  it('ook op gemuteerde posities in versie 3 (spec mindmap-bewerken.md §15.1 punt 1)', () => {
    type A = Record<string, unknown> & { subAspects?: A[] }
    const base = parse(fixture('geldig/plan-v3.binnenzak').text).payload as { aspects: A[] }
    const p = (f: (c: { aspects: A[] }) => void) => {
      const c = structuredClone(base)
      f(c)
      return c
    }
    const third = (fields: Record<string, unknown>) =>
      p((c) => { c.aspects[0].subAspects![0].subAspects = [{ id: '00000000-0000-4000-8000-0000000001ff', title: '', color: '#000000', details: [], ...fields }] })
    const variants: [string, unknown, boolean][] = [
      ['de fixture zelf', base, true],
      ['x als string', p((c) => { c.aspects[0].x = '420' }), false],
      ['x zonder y', p((c) => { delete c.aspects[0].y }), false],
      ['y zonder x', p((c) => { delete c.aspects[0].x }), false],
      ['x: 5001', p((c) => { c.aspects[0].x = 5001 }), false],
      ['x: -5001', p((c) => { c.aspects[0].x = -5001 }), false],
      ['x: 5000 en y: -5000', p((c) => { c.aspects[0].x = 5000; c.aspects[0].y = -5000 }), true],
      ['x: 1.5', p((c) => { c.aspects[0].x = 1.5 }), false],
      ['x: null', p((c) => { c.aspects[0].x = null }), false],
      ['x en y weg', p((c) => { delete c.aspects[0].x; delete c.aspects[0].y }), true],
      ['positie op een subonderdeel', p((c) => { c.aspects[0].subAspects![0].x = -1 }), true],
      ['halve positie op een subonderdeel', p((c) => { delete c.aspects[0].subAspects![0].y }), false],
      ['positie op een derde niveau', third({ x: 3, y: 4 }), true],
      ['ongeldige positie op een derde niveau', third({ x: 3.5, y: 4 }), false],
      ['halve positie op een derde niveau', third({ y: 4 }), false],
      ['width blijft een getal', p((c) => { c.aspects[0].width = 12.5 }), true],
    ]
    for (const [name, v, expected] of variants) {
      expect(ajvValidate.gezinsplanV3(v), name).toBe(expected)
      expect(isValidPayloadV3(v), name).toBe(expected)
      // Versie 4 heeft dezelfde regels voor posities.
      expect(ajvValidate.gezinsplanV4(v), name).toBe(expected)
      expect(isValidPayloadV4(v), name).toBe(expected)
    }
  })

  it('ook op gemuteerde weergaven in versie 4 (#158, T8 d)', () => {
    const base = parse(fixture('geldig/plan-v4.binnenzak').text).payload as Record<string, unknown>
    const withView = (view: unknown) => ({ ...base, view })
    const without = Object.fromEntries(Object.entries(base).filter(([k]) => k !== 'view'))
    const variants: [string, unknown, boolean][] = [
      ['de fixture zelf', base, true],
      ['zonder view', without, true],
      ...(['mindmap', 'boom', 'tabel', 'kaarten', 'levenswiel'] as const).map((v): [string, unknown, boolean] => [v, withView(v), true]),
      ['tijdlijn', withView('tijdlijn'), false],
      ['leeg', withView(''), false],
      ['hoofdletters', withView('MINDMAP'), false],
      ['__proto__', withView('__proto__'), false],
      ['null', withView(null), false],
      ['getal', withView(42), false],
      ['lijst', withView(['tabel']), false],
      ['object', withView({ tabel: true }), false],
      ['lange string', withView('tabel'.repeat(1000)), false],
    ]
    for (const [name, v, expected] of variants) {
      expect(ajvValidate.gezinsplanV4(v), name).toBe(expected)
      expect(isValidPayloadV4(v), name).toBe(expected)
    }
    // Het v3-schema kent `view` niet en laat het dus toe als onbekend veld (ADR-0003 punt 5).
    expect(ajvValidate.gezinsplanV3(withView('tijdlijn'))).toBe(true)
  })
})

describe('§11.3 migrate(n, payload) op elk oud bestand', () => {
  it.each(fixturesIn('oud').map((f) => [f.name, f] as const))('%s wordt een geldige v4 met unieke UUID\'s en zonder oude x/y', (_, f) => {
    const env = parse(f.text)
    // Elk oud bestand is geldig tegen het schema van zijn eigen versie.
    expect(ajvPayloadValid(env)).toBe(true)
    expect(env.schemaVersion).toBeLessThan(CURRENT_SCHEMA_VERSION)
    const out = migrate(env.schemaVersion, env.payload, counterIds())
    expect(ajvValidate.gezinsplanV4(out), JSON.stringify(ajvValidate.gezinsplanV4.errors)).toBe(true)
    expect(isValidPayloadV4(out)).toBe(true)
    // Een oud bestand krijgt geen weergave: dan geldt de mindmap (T8 f).
    expect(out).not.toHaveProperty('view')
    expect(positionKeys(out)).toEqual([])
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

describe('§11.4 migrate() is idempotent op een payload van de huidige versie', () => {
  // Versleutelde fixtures openen pas na de zin (versleuteling.md §5.5); die test format/versleuteling.test.ts.
  it.each(fixturesIn('geldig').filter((f) => f.name !== 'geldig/andere-app.binnenzak' && !f.name.startsWith('geldig/versleuteld')).map((f) => [f.name, f] as const))(
    '%s',
    (_, f) => {
      const env = parse(f.text)
      const payload = env.payload
      expect(migrate(CURRENT_SCHEMA_VERSION, payload)).toBe(payload)
      // Ook de stap 1 -> 2 zelf verandert een geldige v2-payload niet: de keten vanaf 1 geeft
      // hetzelfde als die vanaf 2.
      if (env.schemaVersion === 2) expect(migrate(1, payload, counterIds())).toEqual(migrate(2, payload, counterIds()))
    },
  )
  it('twee keer migreren geeft hetzelfde als één keer', () => {
    const once = migrate(1, parse(fixture('oud/oude-ids.binnenzak').text).payload, counterIds())
    expect(migrate(1, once, counterIds())).toEqual(once)
  })
})

describe('migratie 2 -> 3 (spec mindmap-bewerken.md §3.2, §15.1 punten 2 en 3)', () => {
  const v2 = fixtures.filter((f) => f.name.endsWith('.binnenzak') && (f.group === 'geldig' || f.group === 'oud')).filter((f) => {
    const env = parse(f.text)
    return env.app === 'gezinsplan' && !env.encryption && env.schemaVersion === 2
  })

  it('er zijn v2-fixtures om te migreren, ook een met oude posities', () => {
    expect(v2.map((f) => f.name)).toContain('oud/plan-v2-oude-posities.binnenzak')
    expect(v2.length).toBeGreaterThan(3)
  })

  it.each(v2.map((f) => [f.name, f] as const))('%s wordt een geldige v3 zonder x/y', (_, f) => {
    const payload = parse(f.text).payload
    const before = structuredClone(payload)
    const out = migrate(2, payload, counterIds())
    expect(ajvValidate.gezinsplanV3(out), JSON.stringify(ajvValidate.gezinsplanV3.errors)).toBe(true)
    expect(ajvValidate.gezinsplanV4(out), JSON.stringify(ajvValidate.gezinsplanV4.errors)).toBe(true)
    expect(isValidPayloadV3(out)).toBe(true)
    expect(positionKeys(out)).toEqual([])
    // Puur: de invoer verandert niet.
    expect(payload).toEqual(before)
    // Idempotent: nog eens migreren vanaf 3 doet niets.
    expect(migrate(3, out)).toBe(out)
  })

  it('behoudt width, height, onbekende velden en de volgorde, en maakt geen nieuwe id\'s', () => {
    const payload = parse(fixture('oud/plan-v2-oude-posities.binnenzak').text).payload as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(positionKeys(payload).length).toBeGreaterThan(0)
    const newId = vi.fn(counterIds())
    const out = migrate(2, payload, newId) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(newId).not.toHaveBeenCalled()
    expect(Object.keys(out.aspects[0])).toEqual(['id', 'title', 'color', 'width', 'height', 'details', 'subAspects', 'toekomstVeld'])
    expect(out.aspects[0]).toMatchObject({ width: 320, height: 240, toekomstVeld: 'aspect' })
    expect(out.aspects[0].subAspects[0].toekomstVeld).toBe('subaspect')
    expect(allIds(out)).toEqual(allIds(payload))
  })

  it('een v2-payload zonder x/y komt er identiek uit', () => {
    const payload = parse(fixture('geldig/leeg-plan.binnenzak').text).payload
    expect(positionKeys(payload)).toEqual([])
    expect(migrate(2, payload)).toEqual(payload)
  })

  it('een plan met oude posities opent als gemigreerd, zonder posities', () => {
    const opened = openText(fixture('oud/plan-v2-oude-posities.binnenzak').text)
    expect(opened.migratedFrom).toBe(2)
    expect(opened.readOnly).toBe(false)
    const written = parse(serializePlan(opened.plan, opened.meta))
    expect(written.schemaVersion).toBe(4)
    expect(positionKeys(written.payload)).toEqual([])
  })

  it('keten 1 -> 3: elk oud v1-bestand en elke import verliest zijn oude x/y', () => {
    const legacy = { id: 'oud', familyMember: { id: 'm', name: 'Sam' }, aspects: [{ id: 'a', title: 'T', color: '#FF6B6B', x: 812.5, y: 377, details: [], subAspects: [{ id: 's', title: 'S', color: '#FF6B6B', x: 1, y: 2, details: [] }] }] }
    for (const opened of [openLegacyPlan(legacy), openLegacyPlan(JSON.parse(fixture('import/autosave.json').text)), importGpl(fixture('import/plan.gpl').text), importDsl(fixture('import/plan.dsl.txt').text)]) {
      expect(opened.migratedFrom).toBe(1)
      const written = parse(serializePlan(opened.plan, opened.meta))
      expect(ajvValidate.gezinsplanV4(written.payload)).toBe(true)
      expect(positionKeys(written.payload)).toEqual([])
    }
  })

  it('een app die alleen versie 2 kent, weigert een v3-payload te migreren (nieuwere-payload)', () => {
    const payload = parse(fixture('geldig/plan-v3.binnenzak').text).payload
    expect(codeOf(() => runMigrations(new Map(), 3, 2, payload, { newId: counterIds() }))).toBe('nieuwere-payload')
  })
})

/** Lezen en meteen terugschrijven, zoals de app bij "Bewaren als bestand". */
const roundTrip = (text: string, mutate?: (plan: FamilyPlan) => void) => {
  const opened = openText(text)
  if (mutate) mutate(opened.plan)
  return parse(serializePlan(opened.plan, opened.meta))
}

describe('§11.5 round-trip zonder wijziging', () => {
  it.each(['geldig/plan-v4.binnenzak', 'geldig/plan-v4-zonder-weergave.binnenzak', 'geldig/onbekende-velden-v4.binnenzak'])(
    '%s geeft dezelfde tekst terug (T8 b)',
    (name) => {
      const original = fixture(name).text
      const out = serializePlan(openText(original).plan, openText(original).meta)
      // Zelfs de tekst is gelijk: zelfde volgorde, zelfde inspringing.
      expect(out).toBe(original)
    },
  )

  it.each(['geldig/plan-v2.binnenzak', 'geldig/plan-v2-afbeelding.binnenzak', 'geldig/leeg-plan.binnenzak', 'geldig/onbekende-velden.binnenzak', 'geldig/history-200.binnenzak'])(
    '%s (versie 2) geeft dezelfde tekst als de gemigreerde envelop: alleen schemaVersion en de oude x/y verschillen',
    (name) => {
      const original = fixture(name).text
      const env = parse(original)
      const expected = writeEnvelope({ ...env, schemaVersion: 4, payload: migrate(2, env.payload) })
      expect(serializePlan(openText(original).plan, openText(original).meta)).toBe(expected)
    },
  )

  it.each(['geldig/plan-v3.binnenzak', 'geldig/plan-v3-zonder-posities.binnenzak', 'geldig/onbekende-velden-v3.binnenzak'])(
    '%s (versie 3) opent ongewijzigd: bewaren verschilt alleen in schemaVersion (T8 a)',
    (name) => {
      const original = fixture(name).text
      const env = parse(original)
      expect(env.schemaVersion).toBe(3)
      const opened = openText(original)
      expect(opened.readOnly).toBe(false)
      expect(opened.migratedFrom).toBe(3)
      expect(opened.plan).not.toHaveProperty('view')
      expect(serializePlan(opened.plan, opened.meta)).toBe(writeEnvelope({ ...env, schemaVersion: 4 }))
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
    expect(ajvValidate.gezinsplanV4(written.payload)).toBe(true)
    // Onbekende velden komen na de bekende (spec §2.2).
    expect(Object.keys(written).slice(-1)).toEqual(['toekomstVeld'])
    expect(Object.keys(p.aspects[0]).at(-1)).toBe('toekomstVeld')
  })

  it('onbekende-velden-v3: de onbekende velden blijven, ook na een verplaatsing (spec mindmap-bewerken.md §12)', () => {
    const written = roundTrip(fixture('geldig/onbekende-velden-v3.binnenzak').text, (plan) => {
      expect(setPositionIn(plan, plan.aspects[0].id, -300, 250)).toBe(true)
      expect(setPositionIn(plan, plan.aspects[0].subAspects![0].id, 5, 6)).toBe(true)
    })
    const p = written.payload as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(p.aspects[0]).toMatchObject({ x: -300, y: 250, width: 320, height: 240, toekomstVeld: 'aspect' })
    expect(p.aspects[0].subAspects[0]).toMatchObject({ x: 5, y: 6, toekomstVeld: 'subaspect' })
    expect(p.aspects[0].details[0].toekomstVeld).toEqual(['detail'])
    expect(p.toekomstVeld).toEqual({ niveau: 'payload' })
    expect(written.toekomstVeld).toEqual({ niveau: 'envelop' })
    expect(written.comments[0]).toMatchObject({ toekomstVeld: true })
    expect(ajvValidate.gezinsplanV4(written.payload)).toBe(true)
  })

  it('onbekende-velden-v4: de onbekende velden en de weergave blijven, ook na een andere keuze (T8 g)', () => {
    const written = roundTrip(fixture('geldig/onbekende-velden-v4.binnenzak').text, (plan) => {
      expect(plan.view).toBe('kaarten')
      plan.view = 'levenswiel'
      plan.familyMember.name = 'Sam gewijzigd'
    })
    const p = written.payload as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(p.view).toBe('levenswiel')
    // Bekende velden eerst, in vaste volgorde, onbekende erna (spec §2.2).
    expect(Object.keys(p)).toEqual(['familyMember', 'aspects', 'view', 'toekomstVeld'])
    expect(p.toekomstVeld).toEqual({ niveau: 'payload' })
    expect(p.familyMember.toekomstVeld).toBe('persoon')
    expect(p.aspects[0].toekomstVeld).toBe('aspect')
    expect(p.aspects[0].subAspects[0].toekomstVeld).toBe('subaspect')
    expect(p.aspects[0].details[0].toekomstVeld).toEqual(['detail'])
    expect(p.aspects[1].details[0].sections[0].toekomstVeld).toBe(42)
    expect(written.toekomstVeld).toEqual({ niveau: 'envelop' })
    expect(written.history[0]).toMatchObject({ toekomstVeld: 'history' })
    expect(written.comments[0]).toMatchObject({ toekomstVeld: true })
    expect(ajvValidate.gezinsplanV4(written.payload)).toBe(true)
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

  it('een markeertekst in een positieveld: het bestand opent zonder positie en niets in log of fout bevat ze (spec mindmap-bewerken.md §15.1 punt 15)', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const info = vi.spyOn(console, 'log').mockImplementation(() => {})
    const env = parse(fixture('geldig/plan-v3.binnenzak').text)
    const payload = structuredClone(env.payload) as { aspects: Record<string, unknown>[] }
    payload.aspects[0].x = MARK
    payload.aspects[1].y = MARK
    const opened = openText(JSON.stringify({ ...env, payload }))
    expect(opened.plan.aspects[0].x).toBeUndefined()
    expect(opened.plan.aspects[1].x).toBeUndefined()
    const all = `${JSON.stringify(opened.plan)} ${serializePlan(opened.plan, opened.meta)} ${JSON.stringify([log.mock.calls, warn.mock.calls, info.mock.calls])}`
    expect(all).not.toContain(MARK)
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
    expect(ajvValidate.gezinsplanV4(written.payload), JSON.stringify(ajvValidate.gezinsplanV4.errors)).toBe(true)
    expect(written.schemaVersion).toBe(4)
    expect(written.payload).not.toHaveProperty('view')
    expect(positionKeys(written.payload)).toEqual([])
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
    expect(ajvValidate.gezinsplanV4(env.payload)).toBe(true)
    expect(writeEnvelope(env).endsWith('\n')).toBe(true)
    expect(ajvPayloadValid(env)).toBe(true)
  })
})

describe('posities in het plan (spec mindmap-bewerken.md §15.1)', () => {
  const PLAN_V3 = fixture('geldig/plan-v3.binnenzak').text
  const positionsOf = (plan: FamilyPlan) =>
    plan.aspects.map((a) => [a.x, a.y, (a.subAspects ?? []).map((s) => [s.x, s.y])])

  it('punt 5: opslaan en heropenen geeft dezelfde posities', () => {
    const opened = openText(PLAN_V3)
    expect(positionsOf(opened.plan)).toEqual([[420, -180, [[34, 96]]], [-5000, 5000, []], [undefined, undefined, []]])
    setPositionIn(opened.plan, opened.plan.aspects[2].id, 77, -88)
    const again = openText(serializePlan(opened.plan, opened.meta))
    expect(positionsOf(again.plan)).toEqual([[420, -180, [[34, 96]]], [-5000, 5000, []], [77, -88, []]])
    expect(again.migratedFrom).toBeNull()
  })

  it('punt 6: een plan zonder posities krijgt er geen bij, en buiten schemaVersion en de bewerkte tekst blijft de payload gelijk', () => {
    // Een v2-plan zonder x/y: plan-v2.binnenzak zonder zijn oude posities.
    const base = parse(fixture('geldig/plan-v2.binnenzak').text)
    const payload = migrate(2, base.payload) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    const text = writeEnvelope({ ...base, payload })
    expect(parse(text).schemaVersion).toBe(2)
    expect(positionKeys(parse(text).payload)).toEqual([])
    const opened = openText(text)
    opened.plan.aspects[0].details[0].content = '<p>Gewijzigd</p>'
    const written = parse(serializePlan(opened.plan, opened.meta))
    expect(positionKeys(written.payload)).toEqual([])
    const expected = structuredClone(payload)
    expected.aspects[0].details[0].content = '<p>Gewijzigd</p>'
    expect(written.payload).toEqual(expected)
    expect(written.schemaVersion).toBe(4)
  })

  it('punt 7: schemaVersion 99 opent alleen-lezen; een rare positie wordt alleen op de kopie genormaliseerd', () => {
    const env = parse(fixture('toekomst/schema-99.binnenzak').text)
    const payload = { ...(env.payload as object), aspects: [{ id: '00000000-0000-4000-8000-0000000001fe', title: 'T', color: '#000000', x: 99999, y: 'boven', details: [] }] }
    const value = { ...env, payload }
    const before = structuredClone(value)
    const opened = openEnvelopeValue(value)
    expect(opened.readOnly).toBe(true)
    expect(opened.plan.aspects[0].x).toBeUndefined()
    expect(value).toEqual(before)
  })

  it.each([
    ['ongeldig/positie-buiten-grenzen.binnenzak', { x: 5000, y: -5000 }],
    ['ongeldig/positie-string.binnenzak', undefined],
    ['ongeldig/positie-half.binnenzak', undefined],
    ['ongeldig/positie-null.binnenzak', undefined],
    ['ongeldig/positie-decimaal.binnenzak', { x: 11, y: 0 }],
  ] as const)('punt 8: %s faalt op het schema maar opent genormaliseerd', (name, expected) => {
    const text = fixture(name).text
    const env = parse(text)
    expect(ajvValidate.gezinsplanV3(env.payload)).toBe(false)
    expect(isValidPayloadV3(env.payload)).toBe(false)
    const opened = openText(text)
    expect(opened.readOnly).toBe(false)
    // Deze fixtures zijn versie 3: sinds #158 migreren ze (identiek) naar 4.
    expect(opened.migratedFrom).toBe(3)
    const a = opened.plan.aspects[0]
    expect(a.x === undefined ? undefined : { x: a.x, y: a.y }).toEqual(expected)
    if (expected) expect(Object.is(a.y, -0)).toBe(false)
    const written = parse(serializePlan(opened.plan, opened.meta))
    expect(ajvValidate.gezinsplanV4(written.payload)).toBe(true)
  })

  it('normalizePlan maakt een positie uit het geheugen geldig voor het bestand', () => {
    const opened = openText(PLAN_V3)
    opened.plan.aspects[0].x = 10.6
    opened.plan.aspects[0].y = NaN
    opened.plan.aspects[1].x = 7000
    // Zonder sanitizer weigert de schrijver; met sanitizer wordt het genormaliseerd.
    expect(codeOf(() => serializePlan(opened.plan, opened.meta, { sanitize: false }))).toBe('ongeldig')
    const written = parse(serializePlan(opened.plan, opened.meta)) as Envelope & { payload: { aspects: Record<string, unknown>[] } }
    expect(written.payload.aspects[0]).not.toHaveProperty('x')
    expect(written.payload.aspects[0]).not.toHaveProperty('y')
    expect(written.payload.aspects[1]).toMatchObject({ x: 5000, y: 5000 })
  })
})

describe('de weergave in het plan (#158, B-56, spec weergaven.md §10)', () => {
  const spyConsole = () => (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))

  it('T8 a: migratie 3 -> 4 is de identiteit op elke v3-fixture', () => {
    const v3 = fixtures.filter((f) => f.name.endsWith('.binnenzak')).filter((f) => {
      const env = parse(f.text)
      return env.app === 'gezinsplan' && !env.encryption && env.schemaVersion === 3
    })
    expect(v3.length).toBeGreaterThan(5)
    for (const f of v3) {
      const payload = parse(f.text).payload
      const before = structuredClone(payload)
      const newId = vi.fn(counterIds())
      expect(migrate(3, payload, newId), f.name).toEqual(before)
      expect(newId).not.toHaveBeenCalled()
      expect(payload).toEqual(before)
    }
    expect(codeOf(() => migrate(3, []))).toBe('ongeldig')
    expect(codeOf(() => migrate(3, 'tekst'))).toBe('ongeldig')
  })

  it('plan-v4 met view "tabel" opent met de weergave, niet als migratie, en mag gekoppeld worden', () => {
    const opened = openText(fixture('geldig/plan-v4.binnenzak').text)
    expect(opened.plan.view).toBe('tabel')
    expect(opened.readOnly).toBe(false)
    expect(opened.migratedFrom).toBeNull()
  })

  it('plan-v4-zonder-weergave: het plan krijgt geen veld view, ook niet na bewerken en bewaren', () => {
    const opened = openText(fixture('geldig/plan-v4-zonder-weergave.binnenzak').text)
    expect(opened.plan).not.toHaveProperty('view')
    opened.plan.familyMember.name = 'Ander'
    expect(parse(serializePlan(opened.plan, opened.meta)).payload).not.toHaveProperty('view')
  })

  it.each([
    'ongeldig/weergave-onbekend.binnenzak',
    'ongeldig/weergave-null.binnenzak',
    'ongeldig/weergave-getal.binnenzak',
  ])('T8 c: %s faalt op het schema, opent zonder view en zonder log, en bewaart zonder view', (name) => {
    const spies = spyConsole()
    const text = fixture(name).text
    const env = parse(text)
    expect(ajvValidate.gezinsplanV4(env.payload)).toBe(false)
    expect(isValidPayloadV4(env.payload)).toBe(false)
    const opened = openText(text)
    expect(opened.readOnly).toBe(false)
    expect(opened.migratedFrom).toBeNull()
    expect(opened.plan).not.toHaveProperty('view')
    expect(opened.plan.familyMember.name).toBe('Sam')
    const written = parse(serializePlan(opened.plan, opened.meta))
    expect(written.payload).not.toHaveProperty('view')
    expect(ajvValidate.gezinsplanV4(written.payload)).toBe(true)
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })

  it('T8 c: ook __proto__, hoofdletters, een lijst, een object en een te lange string kosten alleen de weergave', () => {
    const env = parse(fixture('geldig/plan-v4.binnenzak').text)
    for (const view of ['__proto__', 'TABEL', ['tabel'], { tabel: 1 }, 'tabel'.repeat(10_000), true]) {
      const opened = openEnvelopeValue({ ...env, payload: { ...(env.payload as object), view } })
      expect(opened.plan).not.toHaveProperty('view')
      expect(Object.getPrototypeOf(opened.plan)).toBe(Object.prototype)
    }
  })

  it('T8 e: schema-99 en een v5-plan met view "tijdlijn" openen alleen-lezen, de payload blijft onaangeroerd en het scherm krijgt geen view', () => {
    const spies = spyConsole()
    const env = parse(fixture('toekomst/schema-99.binnenzak').text)
    for (const value of [env, { ...env, schemaVersion: 5, payload: { ...(env.payload as object), view: 'tijdlijn' } }]) {
      const before = structuredClone(value)
      const opened = openEnvelopeValue(value)
      expect(opened.readOnly).toBe(true)
      expect(opened.plan).not.toHaveProperty('view')
      expect(value).toEqual(before)
    }
    // Een bekende weergave in een nieuwere versie wordt wel getoond.
    expect(openEnvelopeValue({ ...env, schemaVersion: 5, payload: { ...(env.payload as object), view: 'boom' } }).plan.view).toBe('boom')
    for (const s of spies) expect(s).not.toHaveBeenCalled()
  })

  it('T8 f: v1 en v2 migreren naar een geldige v4 zonder weergave', () => {
    for (const name of ['oud/oude-ids.binnenzak', 'geldig/plan-v2.binnenzak']) {
      const opened = openText(fixture(name).text)
      expect(opened.migratedFrom).toBeLessThan(3)
      const written = parse(serializePlan(opened.plan, opened.meta))
      expect(written.schemaVersion).toBe(4)
      expect(ajvValidate.gezinsplanV4(written.payload)).toBe(true)
      expect(written.payload).not.toHaveProperty('view')
    }
  })

  it('T8 h: normalizePlan met een ongeldige view geeft een plan dat valideert, zonder veld view', () => {
    const opened = openText(fixture('geldig/plan-v4.binnenzak').text)
    for (const view of ['x', null, 42, undefined]) {
      const raw = { ...opened.plan, view } as unknown as FamilyPlan
      const plan = normalizePlan(raw)
      expect(Object.prototype.hasOwnProperty.call(plan, 'view')).toBe(false)
      const env = planToEnvelope(plan, opened.meta)
      expect(env.payload).not.toHaveProperty('view')
      expect(isValidPayloadV4(env.payload)).toBe(true)
      // Zonder sanitizer weigert de schrijver een rare waarde; met sanitizer valideert het bestand.
      if (view !== undefined) expect(codeOf(() => serializePlan(raw, opened.meta, { sanitize: false }))).toBe('ongeldig')
      expect(ajvValidate.gezinsplanV4(parse(serializePlan(raw, opened.meta)).payload)).toBe(true)
    }
    // Een geldige waarde blijft.
    expect(normalizePlan({ ...opened.plan, view: 'boom' }).view).toBe('boom')
  })

  it('kiezen en bewaren: de weergave komt na aspects in de payload, en heropenen geeft dezelfde keuze', () => {
    const opened = openText(fixture('geldig/plan-v4-zonder-weergave.binnenzak').text)
    opened.plan.view = 'mindmap'
    const text = serializePlan(opened.plan, opened.meta)
    expect(Object.keys(parse(text).payload as object)).toEqual(['familyMember', 'aspects', 'view'])
    expect(openText(text).plan.view).toBe('mindmap')
  })
})
