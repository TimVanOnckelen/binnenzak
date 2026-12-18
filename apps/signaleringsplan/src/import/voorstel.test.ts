import { describe, expect, it } from 'vitest'
import { isValidPayloadV1 } from '../format/validate'
import { contactVan, kleurWoord, maakVoorstel, naarPlan, sectieLabel, splitsItem, faseKop, type Blok, type PlanTeksten } from './voorstel'

const r = (tekst: string, kop = false): Blok => ({ soort: 'regel', regel: { tekst, kop } })
const teksten: PlanTeksten = { nietIngedeeldNaam: 'Niet ingedeeld', nietIngedeeldOmschrijving: 'Nog te ordenen' }
let n = 0
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`

describe('herkennen', () => {
  it('kleurwoorden', () => {
    expect(kleurWoord('Rode fase')).toBe('rood')
    expect(kleurWoord('GROEN')).toBe('groen')
    expect(kleurWoord('Gele zone')).toBe('oranje')
    expect(kleurWoord('Gewoon een zin')).toBeNull()
    expect(kleurWoord('Roodachtig')).toBeNull()
  })
  it('labels', () => {
    expect(sectieLabel('Signalen:')).toEqual({ sectie: 'signalen', rest: '' })
    expect(sectieLabel('Wat doe ik?')?.sectie).toBe('doen')
    expect(sectieLabel('Wat doe ik niet?')?.sectie).toBe('nietDoen')
    expect(sectieLabel('Triggers: lawaai')).toEqual({ sectie: 'triggers', rest: 'lawaai' })
    expect(sectieLabel('Contactpersonen')?.sectie).toBe('contacten')
    // Een gewone zin is geen label, ook al staat er "niet" of "doen" in.
    expect(sectieLabel('Hij schreeuwt niet')).toBeNull()
    expect(sectieLabel('We kunnen dit doen als het rustig is, maar niet nu')).toBeNull()
  })
  it('fasekoppen', () => {
    expect(faseKop('Rood: crisis', true)).toMatchObject({ naam: 'Rood', toon: 'rood', rest: 'crisis' })
    expect(faseKop('Fase 2', false)).toMatchObject({ toon: null })
    expect(faseKop('Hij werd rood van schaamte toen het gebeurde in de klas', false)).toBeNull()
  })
  it('contacten', () => {
    expect(contactVan('Moeder: 0470 00 00 00')).toEqual({ rol: 'Moeder', naam: '', telefoon: '0470 00 00 00', wanneer: '' })
    expect(contactVan('Ouders: bellen bij rood')).toEqual({ rol: 'Ouders', naam: '', telefoon: '', wanneer: 'bellen bij rood' })
    expect(contactVan('Zomaar een zin')).toBeNull()
  })
})

describe('items', () => {
  it('knipt een lange regel zonder tekst te verliezen', () => {
    const lang = Array.from({ length: 200 }, (_, i) => `woord${i}`).join(' ')
    const stukken = splitsItem(lang)
    expect(stukken.length).toBeGreaterThan(1)
    expect(stukken.join(' ')).toBe(lang)
    for (const s of stukken) expect(Array.from(s).length).toBeLessThanOrEqual(300)
  })
  it('knipt een woord zonder spaties', () => {
    const stukken = splitsItem('a'.repeat(700))
    expect(stukken.join('')).toBe('a'.repeat(700))
  })
})

describe('van tekst naar voorstel', () => {
  it('plaatst tekst in fasen en lijsten', () => {
    const v = maakVoorstel([
      r('Plan', false),
      r('Groen', true),
      r('Rustig en blij'),
      r('Signalen:'),
      r('Lacht'),
      r('Wat doe ik niet?'),
      r('Storen'),
      r('Oranje', true),
      r('Doen: samen wandelen'),
    ])
    expect(v.nietIngedeeld).toEqual(['Plan'])
    expect(v.fasen.map((f) => [f.naam, f.toon])).toEqual([['Groen', 'groen'], ['Oranje', 'oranje']])
    expect(v.fasen[0]).toMatchObject({ omschrijving: 'Rustig en blij', signalen: ['Lacht'], nietDoen: ['Storen'] })
    expect(v.fasen[1].doen).toEqual(['samen wandelen'])
  })

  it('zet een tekst zonder structuur bij niet ingedeeld', () => {
    const v = maakVoorstel([r('Een brief'), r('Nog een alinea')])
    expect(v.fasen).toEqual([])
    expect(v.nietIngedeeld).toEqual(['Een brief', 'Nog een alinea'])
    expect(naarPlan(v, false, teksten, newId).soort).toBe('leeg')
    expect(naarPlan(v, true, teksten, newId).soort).toBe('plan')
  })

  it('stuurt overtollige items en fasen naar niet ingedeeld', () => {
    const regels: Blok[] = [r('Groen', true), r('Signalen:'), ...Array.from({ length: 25 }, (_, i) => r(`Signaal ${i}`))]
    const v = maakVoorstel(regels)
    expect(v.fasen[0].signalen).toHaveLength(20)
    expect(v.nietIngedeeld).toHaveLength(5)
    const zeven = maakVoorstel(['Groen', 'Oranje', 'Rood', 'Blauw', 'Paars', 'Grijs', 'Groene extra'].map((t) => r(t, true)))
    expect(zeven.fasen).toHaveLength(6)
    expect(zeven.nietIngedeeld).toEqual(['Groene extra'])
  })

  it('maakt een geldig plan, met html-tekens veilig', () => {
    const v = maakVoorstel([r('Rood', true), r('Signalen:'), r('A & B <script>x</script>'), r('Contactpersonen'), r('Tante: 011 33 33 33')])
    const u = naarPlan(v, true, teksten, newId)
    if (u.soort !== 'plan') throw new Error('plan verwacht')
    expect(isValidPayloadV1(u.plan)).toBe(true)
    expect(u.plan.fasen[0].signalen[0].html).toBe('<p>A &amp; B &lt;script&gt;x&lt;/script&gt;</p>')
    expect(u.plan.contacten[0]).toMatchObject({ rol: 'Tante', telefoon: '011 33 33 33' })
  })

  it('weigert meer dan twaalf fasen in plaats van tekst te verliezen', () => {
    const veel = maakVoorstel([r('Groen', true), ...Array.from({ length: 20 * 12 }, (_, i) => r(`los ${i}`))])
    expect(naarPlan(veel, true, teksten, newId).soort).toBe('teVeel')
  })
})

describe('kolomtabel met tekst achter het label (geen verlies)', () => {
  it('de tekst achter de dubbele punt in de labelcel gaat naar "niet ingedeeld"', () => {
    const cel = (tekst: string) => [{ tekst, kop: false }]
    const blokken: Blok[] = [
      {
        soort: 'tabel',
        tabel: {
          rijen: [
            [cel(''), cel('Groen'), cel('Rood')],
            [cel('Signalen: let op de stem'), cel('Praat zacht'), cel('Roept')],
          ],
        },
      },
    ]
    const v = maakVoorstel(blokken)
    expect(v.nietIngedeeld).toContain('let op de stem')
    expect(v.fasen.map((f) => f.signalen)).toEqual([['Praat zacht'], ['Roept']])
  })
})
