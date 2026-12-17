import { describe, expect, it } from 'vitest'
import { GEEN_BASIS, mergeIdSet, mergeOrder, mergeScalar } from './merge3'

/*
 * Drieweg-bouwstenen (#176, ADR-0006). De regels A1 tot A4 en V1 tot V3 komen uit
 * docs/specs/signaleringsplan.md §4.2; deze functies kennen geen app.
 */

describe('mergeScalar (A1 tot A4)', () => {
  it.each([
    // basis, mijn, ander, verwacht
    ['a', 'a', 'a', { conflict: false, waarde: 'a', kant: 'geen' }],
    ['a', 'b', 'a', { conflict: false, waarde: 'b', kant: 'mijn' }], // A1
    ['a', 'a', 'b', { conflict: false, waarde: 'b', kant: 'ander' }], // A1
    ['a', 'b', 'b', { conflict: false, waarde: 'b', kant: 'beide' }], // A2
    ['a', 'b', 'c', { conflict: true, mijn: 'b', ander: 'c' }], // A3
  ] as const)('basis %s, mijn %s, ander %s', (basis, mijn, ander, verwacht) => {
    expect(mergeScalar<string>(basis, mijn, ander)).toEqual(verwacht)
  })

  it('A4: zonder basis is elk verschil een conflict, gelijk is geen conflict', () => {
    expect(mergeScalar(GEEN_BASIS, 'b', 'c')).toEqual({ conflict: true, mijn: 'b', ander: 'c' })
    expect(mergeScalar(GEEN_BASIS, 'b', 'b')).toEqual({ conflict: false, waarde: 'b', kant: 'beide' })
  })

  it('"geen waarde" (undefined of null) is ook een waarde', () => {
    expect(mergeScalar<string | null>(null, 'x', null)).toEqual({ conflict: false, waarde: 'x', kant: 'mijn' })
    expect(mergeScalar<string | undefined>('x', undefined, 'x')).toEqual({ conflict: false, waarde: undefined, kant: 'mijn' })
    expect(mergeScalar<string | null>('x', null, 'y')).toEqual({ conflict: true, mijn: null, ander: 'y' })
  })

  it('gebruikt de opgegeven vergelijking', () => {
    const eq = (a: { f: string }, b: { f: string }) => a.f === b.f
    expect(mergeScalar({ f: 'F' }, { f: 'F' }, { f: 'G' }, eq)).toEqual({ conflict: false, waarde: { f: 'G' }, kant: 'ander' })
  })

  it('is commutatief: mijn en ander wisselen geeft dezelfde waarde of het gespiegelde conflict', () => {
    const waarden = ['a', 'b', 'c']
    for (const b of [...waarden, GEEN_BASIS] as const)
      for (const m of waarden)
        for (const a of waarden) {
          const heen = mergeScalar<string>(b, m, a)
          const terug = mergeScalar<string>(b, a, m)
          expect(heen.conflict).toBe(terug.conflict)
          if (heen.conflict && terug.conflict) expect([terug.mijn, terug.ander]).toEqual([heen.ander, heen.mijn])
          if (!heen.conflict && !terug.conflict) expect(heen.waarde).toBe(terug.waarde)
        }
  })
})

describe('mergeIdSet (contact.faseIds)', () => {
  it.each([
    ['ongewijzigd', ['R'], ['R'], ['R'], ['R']],
    ['toegevoegd aan één kant', ['R'], ['R', 'P'], ['R'], ['R', 'P']],
    ['weggehaald aan één kant', ['O', 'R'], ['O', 'R'], ['R'], ['R']],
    ['aan beide kanten iets anders toegevoegd', ['R'], ['R', 'P'], ['R', 'O'], ['R', 'P', 'O']],
    ['weggehaald aan de ene, toegevoegd aan de andere', ['O', 'R'], ['R'], ['O', 'R', 'G'], ['R', 'G']],
    ['aan beide kanten hetzelfde toegevoegd', [], ['P'], ['P'], ['P']],
  ])('%s', (_n, basis, mijn, ander, verwacht) => {
    expect(mergeIdSet(basis, mijn, ander)).toEqual(verwacht)
  })

  it('wijzigde maar één kant, dan haar lijst zoals ze is (ook de volgorde)', () => {
    expect(mergeIdSet(['R'], ['R'], ['G', 'R'])).toEqual(['G', 'R'])
    expect(mergeIdSet(['O', 'R'], ['R', 'O'], ['O', 'R'])).toEqual(['R', 'O'])
  })

  it('zonder basis: de unie (nooit een conflict), mijn volgorde eerst', () => {
    expect(mergeIdSet(null, ['R', 'O'], ['G', 'R'])).toEqual(['R', 'O', 'G'])
  })

  it('is commutatief als verzameling', () => {
    const b = ['A', 'B', 'C']
    const m = ['A', 'C', 'D']
    const a = ['B', 'C', 'E']
    expect(new Set(mergeIdSet(b, m, a))).toEqual(new Set(mergeIdSet(b, a, m)))
  })
})

describe('mergeOrder (V1 tot V3)', () => {
  const alle = (...ids: string[]) => new Set(ids)

  it('niemand herordende: de volgorde blijft', () => {
    expect(mergeOrder(['G', 'O', 'R'], ['G', 'O', 'R'], ['G', 'O', 'R'], alle('G', 'O', 'R'))).toEqual({
      conflict: false,
      volgorde: ['G', 'O', 'R'],
      kant: 'geen',
    })
  })

  it('V1: alleen één kant herordende, die volgorde', () => {
    expect(mergeOrder(['G', 'O', 'R'], ['G', 'O', 'R'], ['G', 'R', 'O'], alle('G', 'O', 'R'))).toMatchObject({ volgorde: ['G', 'R', 'O'], kant: 'ander' })
    expect(mergeOrder(['G', 'O', 'R'], ['R', 'G', 'O'], ['G', 'O', 'R'], alle('G', 'O', 'R'))).toMatchObject({ volgorde: ['R', 'G', 'O'], kant: 'mijn' })
  })

  it('A2 voor de volgorde: beide kanten herordenden hetzelfde', () => {
    expect(mergeOrder(['G', 'O', 'R'], ['R', 'O', 'G'], ['R', 'O', 'G'], alle('G', 'O', 'R'))).toMatchObject({ volgorde: ['R', 'O', 'G'], kant: 'beide' })
  })

  it('V2: beide kanten verschillend geeft een conflict met de volledige volgorde per keuze', () => {
    expect(mergeOrder(['G', 'O', 'R'], ['O', 'G', 'R'], ['G', 'R', 'O'], alle('G', 'O', 'R'))).toEqual({
      conflict: true,
      mijn: ['O', 'G', 'R'],
      ander: ['G', 'R', 'O'],
    })
  })

  it('V2 neemt de nieuwe onderdelen in beide keuzes mee (V3)', () => {
    const r = mergeOrder(['G', 'O', 'R'], ['O', 'G', 'R', 'P'], ['G', 'R', 'O'], alle('G', 'O', 'R', 'P'))
    expect(r).toEqual({ conflict: true, mijn: ['O', 'G', 'R', 'P'], ander: ['G', 'R', 'P', 'O'] })
  })

  it('V3: voorbeeld 6 van de spec geeft [G, R, P, O]', () => {
    expect(mergeOrder(['G', 'O', 'R'], ['G', 'O', 'R', 'P'], ['G', 'R', 'O'], alle('G', 'O', 'R', 'P'))).toMatchObject({ volgorde: ['G', 'R', 'P', 'O'] })
  })

  it('V3: zonder voorganger vooraan', () => {
    expect(mergeOrder(['G', 'O'], ['N', 'G', 'O'], ['G', 'O'], alle('N', 'G', 'O'))).toMatchObject({ volgorde: ['N', 'G', 'O'] })
  })

  it('V3: een reeks nieuwe onderdelen houdt haar eigen volgorde', () => {
    expect(mergeOrder(['G', 'O'], ['G', 'N1', 'N2', 'N3', 'O'], ['O', 'G'], alle('G', 'O', 'N1', 'N2', 'N3'))).toMatchObject({
      volgorde: ['O', 'G', 'N1', 'N2', 'N3'],
    })
  })

  it('V3: is de voorganger weg, dan de dichtstbijzijnde vorige die nog bestaat, anders vooraan', () => {
    // Mijn: [G, X, N]; X is aan de andere kant verwijderd en zit niet in het resultaat.
    expect(mergeOrder(['G', 'X', 'O'], ['G', 'X', 'N', 'O'], ['G', 'O'], alle('G', 'N', 'O'))).toMatchObject({ volgorde: ['G', 'N', 'O'] })
    expect(mergeOrder(['X', 'O'], ['X', 'N', 'O'], ['O'], alle('N', 'O'))).toMatchObject({ volgorde: ['N', 'O'] })
  })

  it('V3 aan beide kanten na dezelfde voorganger: die van mijn eerst', () => {
    const r = mergeOrder(['G', 'O'], ['G', 'M', 'O'], ['G', 'A', 'O'], alle('G', 'O', 'M', 'A'))
    expect(r).toMatchObject({ volgorde: ['G', 'M', 'A', 'O'] })
    const omgekeerd = mergeOrder(['G', 'O'], ['G', 'A', 'O'], ['G', 'M', 'O'], alle('G', 'O', 'M', 'A'))
    expect(omgekeerd).toMatchObject({ volgorde: ['G', 'A', 'M', 'O'] })
  })

  it('V3 aan beide kanten na een andere voorganger: commutatief', () => {
    const r = mergeOrder(['G', 'O', 'R'], ['G', 'M', 'O', 'R'], ['G', 'O', 'A', 'R'], alle('G', 'O', 'R', 'M', 'A'))
    const s = mergeOrder(['G', 'O', 'R'], ['G', 'O', 'A', 'R'], ['G', 'M', 'O', 'R'], alle('G', 'O', 'R', 'M', 'A'))
    expect(r).toMatchObject({ volgorde: ['G', 'M', 'O', 'A', 'R'] })
    expect(s).toMatchObject({ volgorde: ['G', 'M', 'O', 'A', 'R'] })
  })

  it('wat niet in het resultaat zit, komt er niet in; wat erin moet, ontbreekt nooit', () => {
    // O is aan mijn kant verwijderd en blijft weg; K (behouden na een keuze) staat alleen in ander.
    const r = mergeOrder(['G', 'O', 'K'], ['G'], ['G', 'O', 'K'], alle('G', 'K'))
    expect(r).toMatchObject({ volgorde: ['G', 'K'] })
  })

  it('zonder basis: dezelfde onderlinge volgorde is geen conflict, een andere wel (A4)', () => {
    expect(mergeOrder(null, ['G', 'O'], ['G', 'X', 'O'], alle('G', 'O', 'X'))).toMatchObject({ conflict: false, volgorde: ['G', 'X', 'O'] })
    expect(mergeOrder(null, ['G', 'O'], ['O', 'G'], alle('G', 'O'))).toMatchObject({ conflict: true })
  })

  it('verplaatst naar een andere lijst telt als nieuw in de doellijst', () => {
    // i2 stond in een andere lijst in de basis; mijn zette hem in deze lijst na i1.
    expect(mergeOrder(['i1', 'i3'], ['i1', 'i2', 'i3'], ['i3', 'i1'], alle('i1', 'i2', 'i3'))).toMatchObject({ volgorde: ['i3', 'i1', 'i2'] })
  })

  it('een sleutel als __proto__ of constructor is gewoon een id', () => {
    const r = mergeOrder(['__proto__', 'constructor'], ['constructor', '__proto__'], ['__proto__', 'constructor', 'toString'], alle('__proto__', 'constructor', 'toString'))
    expect(r).toMatchObject({ volgorde: ['constructor', 'toString', '__proto__'] })
    expect(({} as Record<string, unknown>).toString).toBe(Object.prototype.toString)
  })
})
