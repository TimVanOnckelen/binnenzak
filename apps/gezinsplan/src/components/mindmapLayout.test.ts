import { describe, expect, it } from 'vitest'
import type { FamilyPlan, LifeAspect } from '../types'
import { computeLayout, currentPosition } from './mindmapLayout'

const aspect = (id: string, extra: Partial<LifeAspect> = {}): LifeAspect => ({ id, title: id, color: '#FF6B6B', details: [], ...extra })
const plan = (aspects: LifeAspect[]): FamilyPlan => ({
  id: 'p',
  familyMember: { id: 'm', name: 'Sam' },
  aspects,
  createdAt: new Date(0),
  updatedAt: new Date(0),
})
const sizes = { __center: { w: 200, h: 100 }, a: { w: 300, h: 100 }, b: { w: 300, h: 100 }, s: { w: 266, h: 60 } }

describe('computeLayout met posities', () => {
  const auto = computeLayout(plan([aspect('a'), aspect('b')]), sizes, 1.4)!

  it('zet een kaart met positie op haar plek tegenover het midden van de naamkaart', () => {
    const l = computeLayout(plan([aspect('a', { x: 500, y: -200 }), aspect('b')]), sizes, 1.4)!
    expect(currentPosition(plan([aspect('a', { x: 500, y: -200 }), aspect('b')]), l, 'a')).toEqual({ x: 500, y: -200 })
  })

  it('laat de andere kaarten staan (ten opzichte van de naamkaart)', () => {
    const p = plan([aspect('a', { x: 500, y: -200 }), aspect('b')])
    const l = computeLayout(p, sizes, 1.4)!
    const pa = plan([aspect('a'), aspect('b')])
    expect(currentPosition(p, l, 'b')).toEqual(currentPosition(pa, auto, 'b'))
  })

  it('een verbindingslijn volgt de kaart: kant van het midden van de kaart', () => {
    const p = plan([aspect('a', { x: -900, y: 0 }), aspect('b', { x: 900, y: 0 })])
    const l = computeLayout(p, sizes, 1.4)!
    expect(l.links.find((k) => k.to === 'a')!.dir).toBe(-1)
    expect(l.links.find((k) => k.to === 'b')!.dir).toBe(1)
  })

  it('een subonderdeel zonder positie verhuist mee met zijn onderdeel', () => {
    const base = plan([aspect('a', { subAspects: [aspect('s')] })])
    const moved = plan([aspect('a', { x: 300, y: 250, subAspects: [aspect('s')] })])
    const l0 = computeLayout(base, sizes, 1.4)!
    const l1 = computeLayout(moved, sizes, 1.4)!
    const rel = (l: typeof l0) => ({ x: l.boxes.s.x - l.boxes.a.x, y: l.boxes.s.y - l.boxes.a.y })
    expect(rel(l1).x).toBeCloseTo(rel(l0).x)
    expect(rel(l1).y).toBeCloseTo(rel(l0).y)
    expect(currentPosition(moved, l1, 'a')).toEqual({ x: 300, y: 250 })
  })

  it('een subonderdeel met positie staat tegenover de linkerbovenhoek van zijn onderdeel', () => {
    const p = plan([aspect('a', { x: 300, y: 250, subAspects: [aspect('s', { x: 20, y: 150 })] })])
    const l = computeLayout(p, sizes, 1.4)!
    expect(l.boxes.s.x - l.boxes.a.x).toBeCloseTo(20)
    expect(l.boxes.s.y - l.boxes.a.y).toBeCloseTo(150)
    expect(currentPosition(p, l, 's')).toEqual({ x: 20, y: 150 })
    expect(l.links.find((k) => k.to === 's')!.moved).toBe(true)
  })

  it('negeert een halve of rare positie: de automatische plek blijft', () => {
    const l = computeLayout(plan([aspect('a', { x: 5 } as Partial<LifeAspect>), aspect('b')]), sizes, 1.4)!
    expect(l.boxes.a).toEqual(auto.boxes.a)
  })

  it('het blad groeit mee met een kaart die ver weg staat', () => {
    const l = computeLayout(plan([aspect('a', { x: 3000, y: 0 }), aspect('b')]), sizes, 1.4)!
    expect(l.width).toBeGreaterThan(auto.width)
  })
})

// #133: het blad (en dus afdruk, PNG en SVG) past altijd op de pagina, ook met een bubble ver buiten de automatische indeling.
describe('het blad past op het papier (#133)', () => {
  const papier = {
    'A4 staand': 210 / 297,
    'A4 liggend': 297 / 210,
    'A3 staand': 297 / 420,
    'A3 liggend': 420 / 297,
  }
  const ver = plan([
    aspect('a', { x: 5000, y: -5000, subAspects: [aspect('s', { x: -400, y: 900 })] }),
    aspect('b', { x: -4000, y: 3000 }),
  ])
  for (const [naam, ratio] of Object.entries(papier)) {
    it(`${naam}: alle kaarten liggen volledig op het blad, met de verhouding van het papier`, () => {
      const l = computeLayout(ver, sizes, ratio)!
      expect(l.width / l.height).toBeCloseTo(ratio, 5)
      const alle = [l.center, ...Object.values(l.boxes)]
      expect(alle).toHaveLength(4)
      for (const b of alle) {
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(b.y).toBeGreaterThanOrEqual(0)
        expect(b.x + b.w).toBeLessThanOrEqual(l.width + 1e-6)
        expect(b.y + b.h).toBeLessThanOrEqual(l.height + 1e-6)
      }
    })
  }

  it('de afdrukgrootte hangt van het papier af, niet van de posities (300 dpi, 210 mm = 2480 px)', () => {
    const nabij = computeLayout(plan([aspect('a'), aspect('b')]), sizes, 210 / 297)!
    const ver2 = computeLayout(ver, sizes, 210 / 297)!
    for (const l of [nabij, ver2]) {
      const pixelRatio = ((210 / 25.4) * 300) / l.width
      expect(l.width * pixelRatio).toBeCloseTo(2480, 0)
      expect(l.height * pixelRatio).toBeCloseTo((297 / 25.4) * 300, 0)
    }
  })

  it('volgt de bewaarde posities: de onderlinge indeling is die van het bestand, niet de automatische', () => {
    const auto = computeLayout(plan([aspect('a'), aspect('b')]), sizes, 1.4)!
    const eigen = computeLayout(ver, sizes, 1.4)!
    expect(currentPosition(ver, eigen, 'a')).toEqual({ x: 5000, y: -5000 })
    expect(currentPosition(ver, eigen, 'b')).toEqual({ x: -4000, y: 3000 })
    expect(currentPosition(ver, eigen, 's')).toEqual({ x: -400, y: 900 })
    expect(auto.width).toBeLessThan(eigen.width)
  })
})

// #133: de automatische schikking laat nooit twee kaarten overlappen, wat de gemeten hoogtes ook zijn.
describe('automatische schikking zonder overlap (#133)', () => {
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const geenOverlap = (l: NonNullable<ReturnType<typeof computeLayout>>) => {
    const alle = Object.entries({ __center: l.center, ...l.boxes })
    const botsen: string[] = []
    for (let i = 0; i < alle.length; i++) for (let j = i + 1; j < alle.length; j++) if (overlap(alle[i][1], alle[j][1])) botsen.push(`${alle[i][0]}/${alle[j][0]}`)
    expect(botsen).toEqual([])
  }

  it('het voorbeeldplan, met de hoogtes zoals gemeten in de browser', () => {
    const p = plan([
      aspect('thuis', { subAspects: [aspect('week')] }),
      aspect('school', { subAspects: [aspect('huiswerk')] }),
      aspect('vrij'),
      aspect('gezond', { subAspects: [aspect('slaap')] }),
    ])
    const m = { __center: { w: 200, h: 60 }, thuis: { w: 300, h: 218 }, week: { w: 266, h: 200 }, school: { w: 300, h: 218 }, huiswerk: { w: 266, h: 184 }, vrij: { w: 300, h: 199 }, gezond: { w: 300, h: 181 }, slaap: { w: 266, h: 167 } }
    geenOverlap(computeLayout(p, m, 297 / 210)!)
  })

  it('een plan met veel subonderdelen van wisselende hoogte', () => {
    const aspecten = Array.from({ length: 9 }, (_, i) => aspect(`d${i}`, { subAspects: Array.from({ length: (i % 4) + 1 }, (_, j) => aspect(`d${i}s${j}`)) }))
    const m: Record<string, { w: number; h: number }> = { __center: { w: 220, h: 70 } }
    aspecten.forEach((a, i) => {
      m[a.id] = { w: 300, h: 90 + ((i * 37) % 120) }
      a.subAspects!.forEach((s, j) => (m[s.id] = { w: 266, h: 60 + ((i * 53 + j * 29) % 160) }))
    })
    for (const ratio of [210 / 297, 297 / 210]) geenOverlap(computeLayout(plan(aspecten), m, ratio)!)
  })
})
