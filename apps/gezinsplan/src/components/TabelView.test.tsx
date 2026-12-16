import { describe, expect, it } from 'vitest'
import { TabelView } from './TabelView'
import { maakDomRender } from './weergaven.test-hulp'
import { emptyPlan, examplePlan, newAspect } from '../model'
import { voorbeeldPlan } from '../voorbeeld'
import { t } from '../i18n'
import type { FamilyPlan, LifeAspect } from '../types'

// #159, spec docs/specs/weergaven.md §4 en §8. Alle plannen zijn verzonnen.
const render = maakDomRender()
const show = (plan: FamilyPlan) => render(<TabelView plan={plan} pageSize="A4" orientation="landscape" />)
const plan = (aspects: LifeAspect[]): FamilyPlan => {
  const p = emptyPlan()
  p.familyMember.name = 'Sam'
  p.aspects = aspects
  return p
}
const kolommen = (el: HTMLElement) => [...el.querySelectorAll('thead th')].map((th) => th.textContent)

describe('TabelView', () => {
  it('heeft een caption, kolomkoppen met scope="col" en rijkoppen met scope="row"', () => {
    const el = show(voorbeeldPlan())
    expect(el.querySelector('table > caption')!.textContent).toBe(t('weergaven.tabel.caption', { naam: voorbeeldPlan().familyMember.name }))
    const koppen = [...el.querySelectorAll('thead th')]
    expect(koppen.length).toBeGreaterThan(1)
    expect(koppen.every((th) => th.getAttribute('scope') === 'col')).toBe(true)
    const rijen = [...el.querySelectorAll('tbody tr')]
    expect(rijen.length).toBe(7)
    for (const tr of rijen) {
      const th = tr.querySelectorAll('th')
      expect(th).toHaveLength(1)
      expect(th[0].getAttribute('scope')).toBe('row')
      expect(tr.firstElementChild).toBe(th[0])
    }
  })

  it('geeft bij Situatie, Doel en Acties precies die drie kolommen, en bij andere labels die andere', () => {
    expect(kolommen(show(plan([newAspect('Thuis', '#112233', ['<p><strong>Situatie:</strong> a</p>', '<p><strong>Doel:</strong> b</p>', '<p><strong>Acties:</strong> c</p>'])])))).toEqual([
      t('weergaven.tabel.onderdeel'), 'Situatie', 'Doel', 'Acties',
    ])
    expect(kolommen(show(plan([newAspect('Thuis', '#112233', ['<p><strong>Wie:</strong> a</p>', '<p><strong>Wanneer:</strong> b</p>'])])))).toEqual([
      t('weergaven.tabel.onderdeel'), 'Wie', 'Wanneer',
    ])
  })

  it('geeft het voorbeeldplan de kolommen uit de spec (4.6) en het testplan die van 4.5', () => {
    expect(kolommen(show(voorbeeldPlan()))).toEqual([t('weergaven.tabel.onderdeel'), 'Situatie', 'Doel', 'Acties'])
    const k = kolommen(show(examplePlan()))
    expect(k).toHaveLength(20)
    expect(k.slice(0, 4)).toEqual([t('weergaven.tabel.onderdeel'), 'Situatie', 'Sterke punten', 'Uitdagingen'])
    expect(k.at(-1)).toBe('Begeleiding')
  })

  it('geeft een onderdeel zonder dat label een lege cel', () => {
    const el = show(plan([
      newAspect('A', '#112233', ['<p><strong>Situatie:</strong> a</p>', '<p><strong>Doel:</strong> b</p>']),
      newAspect('B', '#112233', ['<p><strong>Doel:</strong> c</p>']),
    ]))
    const rijB = el.querySelectorAll('tbody tr')[1]
    const cellen = [...rijB.querySelectorAll('td')]
    expect(cellen).toHaveLength(2)
    expect(cellen[0].innerHTML).toBe('')
    expect(cellen[1].textContent).toBe('c')
  })

  it('zet "Andere notities" alleen en als laatste kolom als een blok geen label heeft', () => {
    expect(kolommen(show(plan([newAspect('A', '#112233', ['<p><strong>Doel:</strong> b</p>'])])))).not.toContain(t('weergaven.tabel.andere'))
    const k = kolommen(show(plan([newAspect('A', '#112233', ['<p>zomaar een notitie</p>', '<p><strong>Doel:</strong> b</p>'])])))
    expect(k.at(-1)).toBe(t('weergaven.tabel.andere'))
  })

  it('laat elke subonderdeelrij het bovenliggende onderdeel noemen', () => {
    const p = voorbeeldPlan()
    const el = show(p)
    const rijen = [...el.querySelectorAll('tbody tr')]
    const verwacht = p.aspects.flatMap((a) => [a.title, ...(a.subAspects ?? []).map((s) => s.title)])
    expect(rijen.map((r) => r.querySelector('th')!.textContent!.replace(/^.*: /, ''))).toEqual(verwacht)
    p.aspects.forEach((a) => {
      for (const s of a.subAspects ?? []) {
        const rij = rijen.find((r) => r.querySelector('th')!.textContent!.endsWith(s.title))!
        expect(rij.querySelector('th')!.textContent).toContain(t('weergaven.tabel.subonderdeelVan', { titel: a.title }))
      }
    })
    // Hoofdonderdelen noemen geen ouder.
    expect(rijen[0].querySelector('th')!.textContent).toBe(p.aspects[0].title)
  })

  it('zet de tabel in een scrollvlak met role="region", een naam en tabindex="0"', () => {
    const el = show(voorbeeldPlan())
    const vlak = el.querySelector('[role="region"]')!
    expect(vlak.getAttribute('tabindex')).toBe('0')
    const naam = el.querySelector(`#${CSS.escape(vlak.getAttribute('aria-labelledby')!)}`)
    expect(naam).toBe(el.querySelector('caption'))
    expect(vlak.contains(el.querySelector('table'))).toBe(true)
  })

  it('houdt een ingebedde tabel en een QR-afbeelding zichtbaar met alt', () => {
    const el = show(examplePlan())
    expect(el.querySelector('td table')).not.toBeNull()
    const img = el.querySelector('td img')!
    expect(img).not.toBeNull()
    expect(img.getAttribute('alt')).toBeTruthy()
  })

  it('heeft geen bewerkbaar veld', () => {
    const el = show(examplePlan())
    expect(el.querySelector('input, textarea, select, [contenteditable]:not([contenteditable="false"])')).toBeNull()
  })

  it('toont zonder onderdelen de naam en de melding, geen tabel met alleen koppen', () => {
    const el = show(emptyPlan())
    expect(el.querySelector('table')).toBeNull()
    expect(el.textContent).toContain(t('weergaven.leeg'))
  })
})
