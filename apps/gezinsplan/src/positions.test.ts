import { describe, expect, it } from 'vitest'
import {
  POSITION_MAX,
  POSITION_MIN,
  clearAllPositionsIn,
  clearPositionIn,
  hasPositions,
  normalizePayloadPositions,
  normalizePosition,
  setPositionIn,
} from './positions'
import type { FamilyPlan, LifeAspect } from './types'

// Spec docs/specs/mindmap-bewerken.md §2.3 (normalisatie), §6.3 (recepten voor de store) en §15.1
// punt 8 (een test per geval). Alleen fictieve gegevens.

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

function plan(): FamilyPlan {
  const aspect = (n: number, extra: Partial<LifeAspect> = {}): LifeAspect => ({ id: id(n), title: `Onderdeel ${n}`, color: '#FF6B6B', details: [], ...extra })
  return {
    id: id(1),
    familyMember: { id: id(2), name: 'Sam' },
    aspects: [
      aspect(10, { x: 420, y: -180, subAspects: [aspect(11, { x: 34, y: 96 }), aspect(12, { subAspects: [aspect(13, { x: 1, y: 2 })] })] }),
      aspect(20),
    ],
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }
}

describe('grenzen', () => {
  it('zijn -5000 en 5000 (spec §2.2)', () => {
    expect(POSITION_MIN).toBe(-5000)
    expect(POSITION_MAX).toBe(5000)
  })
})

describe('normalizePosition: een geval per test (spec §2.3, §15.1 punt 8)', () => {
  it('een geldig paar blijft', () => expect(normalizePosition(420, -180)).toEqual({ x: 420, y: -180 }))
  it('beide ontbreken: geen positie', () => expect(normalizePosition(undefined, undefined)).toBeUndefined())
  it('NaN: geen positie', () => expect(normalizePosition(NaN, 10)).toBeUndefined())
  it('Infinity: geen positie', () => expect(normalizePosition(10, Infinity)).toBeUndefined())
  it('-Infinity: geen positie', () => expect(normalizePosition(-Infinity, 10)).toBeUndefined())
  it('een string ("12"): geen positie, geen stille omzetting', () => expect(normalizePosition('12', 30)).toBeUndefined())
  it('een boolean: geen positie', () => expect(normalizePosition(true, 30)).toBeUndefined())
  it('een object: geen positie', () => expect(normalizePosition({}, 30)).toBeUndefined())
  it('een array: geen positie', () => expect(normalizePosition([], 30)).toBeUndefined())
  it('null: geen positie', () => expect(normalizePosition(null, null)).toBeUndefined())
  it('een half paar (alleen x): geen positie', () => expect(normalizePosition(10, undefined)).toBeUndefined())
  it('een half paar (alleen y): geen positie', () => expect(normalizePosition(undefined, 10)).toBeUndefined())
  it('5001 wordt 5000', () => expect(normalizePosition(5001, 0)).toEqual({ x: 5000, y: 0 }))
  it('-99999 wordt -5000', () => expect(normalizePosition(0, -99999)).toEqual({ x: 0, y: -5000 }))
  it('10.6 wordt 11', () => expect(normalizePosition(10.6, 0)).toEqual({ x: 11, y: 0 }))
  it('-0.4 wordt 0 (geen -0)', () => {
    const p = normalizePosition(-0.4, 0)!
    expect(Object.is(p.x, 0)).toBe(true)
  })
  it('-0 wordt 0', () => {
    const p = normalizePosition(-0, -0)!
    expect(Object.is(p.x, 0)).toBe(true)
    expect(Object.is(p.y, 0)).toBe(true)
  })
  it('klemmen na afronden: -7000.4 wordt -5000, 5000.4 wordt 5000', () => {
    expect(normalizePosition(-7000.4, 5000.4)).toEqual({ x: -5000, y: 5000 })
  })
  it('een groot getal als 1e308 wordt 5000', () => expect(normalizePosition(1e308, -1e308)).toEqual({ x: 5000, y: -5000 }))
})

describe('normalizePayloadPositions (vóór de schemacontrole, spec §2.3)', () => {
  const aspect = (fields: Record<string, unknown>) => ({ id: id(10), title: 'T', color: '#FF6B6B', ...fields, details: [] })

  it('raakt een payload zonder posities niet aan (dezelfde referentie)', () => {
    const p = { familyMember: { id: id(2), name: 'Sam' }, aspects: [aspect({}), aspect({ width: 3 })] }
    expect(normalizePayloadPositions(p)).toBe(p)
  })

  it('normaliseert op elk niveau, behoudt onbekende velden en de volgorde, en wijzigt de invoer niet', () => {
    const p = {
      familyMember: { id: id(2), name: 'Sam' },
      aspects: [
        {
          ...aspect({ x: 10.6, y: '3', toekomst: 1 }),
          subAspects: [{ ...aspect({ x: 99999, y: -0.4 }), subAspects: [aspect({ x: null, y: null })] }],
        },
      ],
      extra: true,
    }
    const before = structuredClone(p)
    const out = normalizePayloadPositions(p) as typeof p
    expect(p).toEqual(before)
    const a = out.aspects[0] as Record<string, unknown>
    expect(a).not.toHaveProperty('x')
    expect(a).not.toHaveProperty('y')
    expect(a.toekomst).toBe(1)
    const sub = (a.subAspects as Record<string, unknown>[])[0]
    expect(sub).toMatchObject({ x: 5000, y: 0 })
    expect(Object.keys(sub)).toEqual(['id', 'title', 'color', 'x', 'y', 'details', 'subAspects'])
    expect((sub.subAspects as Record<string, unknown>[])[0]).not.toHaveProperty('x')
    expect(out.extra).toBe(true)
  })

  it('laat vreemde structuren staan voor de schemacontrole (geen fout)', () => {
    const odd = { familyMember: {}, aspects: [1, 'x', null, { subAspects: 'geen lijst' }] }
    expect(normalizePayloadPositions(odd)).toEqual(odd)
    const notArray = { aspects: {} }
    expect(normalizePayloadPositions(notArray)).toBe(notArray)
  })

  it('een __proto__-sleutel wordt geen positie (spec §14 punt 3)', () => {
    const a = JSON.parse('{"id":"a","title":"","color":"#000000","details":[],"__proto__":{"x":5,"y":6}}')
    const out = normalizePayloadPositions({ aspects: [a] }) as { aspects: Record<string, unknown>[] }
    expect(Object.prototype.hasOwnProperty.call(out.aspects[0], 'x')).toBe(false)
    expect(({} as Record<string, unknown>).x).toBeUndefined()
  })
})

describe('recepten voor de store (spec §6.3)', () => {
  it('setPositionIn zet een genormaliseerde positie, ook op een subonderdeel en dieper', () => {
    const p = plan()
    expect(setPositionIn(p, id(20), 10.6, -99999)).toBe(true)
    expect(p.aspects[1]).toMatchObject({ x: 11, y: -5000 })
    expect(setPositionIn(p, id(11), 1, 2)).toBe(true)
    expect(p.aspects[0].subAspects![0]).toMatchObject({ x: 1, y: 2 })
    expect(setPositionIn(p, id(13), 7, 8)).toBe(true)
    expect(p.aspects[0].subAspects![1].subAspects![0]).toMatchObject({ x: 7, y: 8 })
  })

  it('setPositionIn geeft false bij dezelfde waarde of een onbekende id, en verandert dan niets', () => {
    const p = plan()
    const before = structuredClone(p)
    expect(setPositionIn(p, id(10), 420, -180)).toBe(false)
    expect(setPositionIn(p, id(10), 420.2, -180.4)).toBe(false)
    expect(setPositionIn(p, id(99), 1, 1)).toBe(false)
    expect(setPositionIn(p, id(2), 1, 1)).toBe(false) // de naamkaart heeft geen positie
    expect(p).toEqual(before)
  })

  it('setPositionIn met NaN of Infinity wist de positie, of doet niets zonder positie (spec §13)', () => {
    const p = plan()
    expect(setPositionIn(p, id(20), NaN, 1)).toBe(false)
    expect(p.aspects[1]).not.toHaveProperty('x')
    expect(setPositionIn(p, id(10), Infinity, 1)).toBe(true)
    expect(p.aspects[0]).not.toHaveProperty('x')
    expect(p.aspects[0]).not.toHaveProperty('y')
  })

  it('clearPositionIn wist één positie, en geeft false zonder positie of bij een onbekende id', () => {
    const p = plan()
    expect(clearPositionIn(p, id(11))).toBe(true)
    expect(p.aspects[0].subAspects![0]).not.toHaveProperty('x')
    expect(p.aspects[0]).toMatchObject({ x: 420, y: -180 })
    expect(clearPositionIn(p, id(11))).toBe(false)
    expect(clearPositionIn(p, id(20))).toBe(false)
    expect(clearPositionIn(p, id(99))).toBe(false)
  })

  it('clearPositionIn telt een sleutel met undefined (uit normalizePlan) niet als positie', () => {
    const p = plan()
    p.aspects[1].x = undefined
    p.aspects[1].y = undefined
    expect(clearPositionIn(p, id(20))).toBe(false)
    expect(hasPositions({ ...p, aspects: [p.aspects[1]] })).toBe(false)
  })

  it('clearAllPositionsIn wist alle posities op elk niveau, en geeft false als er geen waren', () => {
    const p = plan()
    expect(hasPositions(p)).toBe(true)
    expect(clearAllPositionsIn(p)).toBe(true)
    expect(hasPositions(p)).toBe(false)
    expect(JSON.stringify(p)).not.toMatch(/"x"|"y"/)
    expect(clearAllPositionsIn(p)).toBe(false)
  })

  it('hasPositions ziet ook een positie op een diep niveau', () => {
    const p = plan()
    clearPositionIn(p, id(10))
    clearPositionIn(p, id(11))
    expect(hasPositions(p)).toBe(true)
    clearPositionIn(p, id(13))
    expect(hasPositions(p)).toBe(false)
  })
})
