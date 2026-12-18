import { describe, expect, it } from 'vitest'
import { afdrukRegelsCss, bepaalAfdruk, bordKolommen, GROTER_FACTOR, LETTER, lettergroottes, startGrootte, type Papier } from './papier'

const PAPIEREN: Papier[] = ['A4', 'A3']

describe('lettergrootte van de afdruk (spec §6.3)', () => {
  it('heeft de waarden uit de spec: 12/10 pt op A4 en 16/14 pt op A3', () => {
    expect(LETTER.A4).toMatchObject({ standaard: 12, minimum: 10, fasekop: 16, plankop: 20 })
    expect(LETTER.A3).toMatchObject({ standaard: 16, minimum: 14, fasekop: 24, plankop: 28 })
    expect(LETTER.A4.voet).toBeGreaterThanOrEqual(9)
  })

  it('"Groter lettertype" is 125 % van de standaard en het minimum blijft', () => {
    for (const p of PAPIEREN) {
      expect(startGrootte(p, true)).toBe(LETTER[p].standaard * GROTER_FACTOR)
      expect(lettergroottes(p, true).at(-1)).toBe(LETTER[p].minimum)
    }
  })

  it('geen enkele stap zakt onder het minimum, en de lijst daalt tot het minimum', () => {
    for (const p of PAPIEREN) {
      for (const groter of [false, true]) {
        const lijst = lettergroottes(p, groter)
        expect(Math.min(...lijst)).toBe(LETTER[p].minimum)
        expect(lijst[0]).toBe(startGrootte(p, groter))
        expect(lijst).toEqual([...lijst].sort((a, b) => b - a))
      }
    }
  })

  it('past het bord bij de standaardgrootte, dan blijft de grootte staan', () => {
    const k = bepaalAfdruk({ papier: 'A4', groter: false, view: undefined, aantalFasen: 3, past: () => true })
    expect(k).toEqual({ modus: 'bord', pt: 12, melding: null })
  })

  it('verkleint stap voor stap tot het past', () => {
    const k = bepaalAfdruk({ papier: 'A4', groter: false, view: 'bord', aantalFasen: 3, past: (pt) => pt <= 11 })
    expect(k).toEqual({ modus: 'bord', pt: 11, melding: null })
  })

  it('bereikt het minimum zonder dat het past: melding en overloop, nooit verder verkleinen', () => {
    for (const p of PAPIEREN) {
      const gemeten: number[] = []
      const k = bepaalAfdruk({ papier: p, groter: false, view: 'bord', aantalFasen: 3, past: (pt) => (gemeten.push(pt), false) })
      expect(k).toEqual({ modus: 'leesversie', pt: LETTER[p].minimum, melding: 'past-niet' })
      expect(Math.min(...gemeten)).toBe(LETTER[p].minimum)
    }
  })

  it('past het precies bij het minimum, dan is er nog een bord en geen melding', () => {
    const k = bepaalAfdruk({ papier: 'A3', groter: false, view: 'bord', aantalFasen: 3, past: (pt) => pt === 14 })
    expect(k).toEqual({ modus: 'bord', pt: 14, melding: null })
  })

  it('meer dan 6 fasen en de gekozen leesversie meten niet en gaan naar de leesversie', () => {
    const nooit = () => {
      throw new Error('niet meten')
    }
    expect(bepaalAfdruk({ papier: 'A4', groter: false, view: 'bord', aantalFasen: 7, past: nooit })).toEqual({ modus: 'leesversie', pt: 12, melding: 'te-veel-fasen' })
    expect(bepaalAfdruk({ papier: 'A4', groter: false, view: 'leesversie', aantalFasen: 3, past: nooit })).toEqual({ modus: 'leesversie', pt: 12, melding: null })
  })

  it('elk aantal fasen tot 6 heeft een indeling met hoogstens drie kolommen', () => {
    expect([1, 2, 3, 4, 5, 6].map(bordKolommen)).toEqual([1, 2, 3, 2, 3, 3])
  })

  it('zet alleen een getal in het stijlblad', () => {
    expect(afdrukRegelsCss(12.5)).toContain('--afdruk-pt: 12.5pt')
    expect(afdrukRegelsCss(Number.NaN)).toContain('--afdruk-pt: 12pt')
    expect(afdrukRegelsCss(9999)).toContain('--afdruk-pt: 40pt')
  })
})
