import { describe, expect, it } from 'vitest'
import { COLORS } from '../constants'
import { WIT, ZWART, contrast, regels, taartpunten, tekstKleur } from './wielMaat'

describe('taartpunten (#160)', () => {
  it.each([1, 2, 3, 5, 12])('%i onderdelen: aaneensluitend, zonder overlap, samen 360 graden', (n) => {
    const p = taartpunten(n)
    expect(p).toHaveLength(n)
    expect(p[0].begin).toBe(0)
    for (let i = 0; i < n; i++) {
      expect(p[i].eind).toBeGreaterThan(p[i].begin)
      if (i > 0) expect(p[i].begin).toBeCloseTo(p[i - 1].eind, 9)
    }
    expect(p[n - 1].eind).toBeCloseTo(360, 9)
    expect(p.reduce((s, x) => s + x.eind - x.begin, 0)).toBeCloseTo(360, 9)
  })

  it('1 is een volledige ring, 2 zijn twee helften', () => {
    expect(taartpunten(1)).toEqual([{ begin: 0, eind: 360 }])
    expect(taartpunten(2)).toEqual([{ begin: 0, eind: 180 }, { begin: 180, eind: 360 }])
  })

  it('ongeldige aantallen geven niets', () => {
    expect(taartpunten(0)).toEqual([])
    expect(taartpunten(-1)).toEqual([])
    expect(taartpunten(1.5)).toEqual([])
  })
})

describe('tekstKleur (#160)', () => {
  const kleuren = [...COLORS, '#ffffff', '#000000', '#777777', '#fefefe', '#010101']
  it.each(kleuren)('tekst op %s haalt 4,5:1', (vul) => {
    const tekst = tekstKleur(vul)
    expect([ZWART, WIT]).toContain(tekst)
    expect(contrast(vul, tekst)).toBeGreaterThanOrEqual(4.5)
  })
  it('een ongeldige kleur valt terug op zwart', () => {
    expect(tekstKleur('rood')).toBe(ZWART)
  })
})

describe('regels (#160)', () => {
  it('breekt op woorden en laat korte tekst ongemoeid', () => {
    expect(regels('een twee drie', 20, 2)).toEqual(['een twee drie'])
    expect(regels('een twee drie', 8, 4)).toEqual(['een twee', 'drie'])
  })
  it('kapt af met een beletselteken op het maximum aantal regels', () => {
    const r = regels('a'.repeat(500), 10, 4)
    expect(r).toHaveLength(4)
    expect(r[3].endsWith('…')).toBe(true)
    expect(r.every((x) => x.length <= 10)).toBe(true)
  })
  it('lege tekst geeft geen regels', () => {
    expect(regels('   ', 10, 2)).toEqual([])
  })
})
