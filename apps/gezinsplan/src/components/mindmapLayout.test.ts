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
