import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { LevenswielView } from './LevenswielView'
import { maakDomRender } from './weergaven.test-hulp'
import { COLORS } from '../constants'
import { emptyPlan, newAspect } from '../model'
import { voorbeeldPlan } from '../voorbeeld'
import { t } from '../i18n'
import { contrast, nummerGrootte, rechthoekInPunt, taartpunten, tekstMidden, titelInPunt } from '../views/wielMaat'
import type { FamilyPlan } from '../types'

// #160, spec docs/specs/weergaven.md §5. Alleen verzonnen plannen.
const render = maakDomRender()
const mockBreedte = (px: number) => {
  const orig = window.matchMedia
  window.matchMedia = ((q: string) => {
    const m = /max-width:\s*(\d+)px/.exec(q)
    return { matches: m ? px <= Number(m[1]) : false, media: q, addEventListener: () => {}, removeEventListener: () => {} }
  }) as unknown as typeof window.matchMedia
  return () => {
    window.matchMedia = orig
  }
}
const show = (plan: FamilyPlan) => render(<LevenswielView plan={plan} pageSize="A4" orientation="portrait" />)

const planMet = (n: number, doel = true): FamilyPlan => {
  const p = emptyPlan()
  p.familyMember.name = 'Sam'
  p.aspects = Array.from({ length: n }, (_, i) =>
    newAspect(`Onderdeel ${i + 1}`, COLORS[i % COLORS.length], doel ? [`<p><strong>Doel:</strong> Doel nummer ${i + 1}</p>`] : ['<p><strong>Situatie:</strong> iets</p>']),
  )
  return p
}

describe('LevenswielView', () => {
  it('toont per hoofdonderdeel een taartpunt; breed en weinig onderdelen: titel in het wiel, doel in de lijst', () => {
    const herstel = mockBreedte(1366)
    try {
      const el = show(planMet(3))
      const svg = el.querySelector('svg')!
      expect(svg.querySelectorAll('path')).toHaveLength(3)
      const alt = el.querySelector('ul.wiel-alt')!.textContent!
      for (let i = 1; i <= 3; i++) {
        expect(svg.textContent).toContain(`Onderdeel ${i}`)
        expect(alt).toContain(`Onderdeel ${i}`)
        expect(alt).toContain(`Doel nummer ${i}`)
      }
      expect(svg.textContent).not.toContain('Doel nummer')
    } finally {
      herstel()
    }
  })

  it('zonder doel meldt de lijst het ontbrekende doel en staat dat nooit in de taartpunt', () => {
    const el = show(planMet(2, false))
    expect(el.querySelector('svg')!.textContent).not.toContain('iets')
    expect(el.querySelector('svg')!.textContent).not.toContain(t('weergaven.wiel.geenDoel'))
    expect(el.querySelector('ul.wiel-alt')!.textContent).toContain(t('weergaven.wiel.geenDoel'))
  })

  it('de svg heeft role="img" en een naam; het alternatief bevat elk onderdeel met zijn volledig doel', () => {
    const lang = 'woord '.repeat(100).trim()
    const p = planMet(2)
    p.aspects[0].details = [{ ...p.aspects[0].details[0], content: `<p><strong>Doel:</strong> ${lang}</p>` }]
    const el = show(p)
    const svg = el.querySelector('svg')!
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toBe(t('weergaven.wiel.naam', { naam: 'Sam' }))
    expect(svg.textContent).not.toContain(lang)
    const alt = el.querySelector('ul.wiel-alt')!
    expect(alt.textContent).toContain(lang)
    expect(alt.textContent).toContain('Onderdeel 2')
    expect(alt.textContent).toContain('Doel nummer 2')
  })

  it('het alternatief noemt subonderdelen en meldt een ontbrekend doel', () => {
    const plan = voorbeeldPlan()
    const el = show(plan)
    const alt = el.querySelector('ul.wiel-alt')!
    for (const a of plan.aspects) {
      expect(alt.textContent).toContain(a.title)
      for (const s of a.subAspects ?? []) expect(alt.textContent).toContain(s.title)
    }
    const zonder = show(planMet(1, false))
    expect(zonder.querySelector('ul.wiel-alt')!.textContent).toContain(t('weergaven.wiel.geenDoel'))
  })

  it.each([1, 2, 12])('een plan met %i onderdelen geeft evenveel taartpunten', (n) => {
    expect(show(planMet(n)).querySelectorAll('svg path')).toHaveLength(n)
  })

  it('de tekst op elke taartpunt haalt 4,5:1', () => {
    const p = planMet(8)
    p.aspects.push(newAspect('Wit', '#ffffff', []), newAspect('Zwart', '#000000', []), newAspect('Grijs', '#777777', []))
    const el = show(p)
    const paden = [...el.querySelectorAll('svg path')]
    const teksten = [...el.querySelectorAll('svg text')].slice(0, paden.length)
    expect(teksten).toHaveLength(paden.length)
    paden.forEach((pad, i) => {
      expect(contrast(pad.getAttribute('fill')!, teksten[i].getAttribute('fill')!)).toBeGreaterThanOrEqual(4.5)
    })
  })

  it('meer dan 12 onderdelen: geen wiel, wel de melding en de lijst', () => {
    const el = show(planMet(13))
    expect(el.querySelector('svg')).toBeNull()
    expect(el.textContent).toContain(t('weergaven.wiel.teVeel', { max: 12 }))
    const alt = el.querySelector('ul.wiel-alt') as HTMLElement
    expect(alt.hidden).toBe(false)
    expect(alt.querySelectorAll(':scope > li')).toHaveLength(13)
  })

  it('de knop heeft één vaste naam en aria-expanded die met de toestand wisselt', () => {
    const herstel = mockBreedte(1366)
    try {
      const el = show(planMet(2))
      const knop = el.querySelector('button[aria-expanded]') as HTMLButtonElement
      const alt = el.querySelector('ul.wiel-alt') as HTMLElement
      expect(knop.textContent).toBe('Levenswiel als tekst')
      const begin = knop.getAttribute('aria-expanded')
      expect(alt.hidden).toBe(begin === 'false')
      act(() => knop.click())
      expect(knop.textContent).toBe('Levenswiel als tekst')
      expect(knop.getAttribute('aria-expanded')).toBe(begin === 'true' ? 'false' : 'true')
      expect(alt.hidden).toBe(begin === 'true')
    } finally {
      herstel()
    }
  })

  it('heeft geen bewerkbaar veld, geen externe afbeelding en geen http-verwijzing', () => {
    const el = show(planMet(4))
    expect(el.querySelectorAll('input, textarea, select, [contenteditable]')).toHaveLength(0)
    expect(el.querySelectorAll('img')).toHaveLength(0)
    expect(el.innerHTML).not.toMatch(/https?:/)
  })

  it('ongeldige kleur: vaste veilige vulling, tekst met 4,5:1, geen vaste hex voor rand en naam', () => {
    const p = planMet(2)
    p.aspects[0].color = 'rood' as string
    const el = show(p)
    const pad = el.querySelector('svg path')!
    expect(pad.getAttribute('fill')).toBe('#cccccc')
    const tekst = el.querySelector('svg text')!
    expect(contrast('#cccccc', tekst.getAttribute('fill')!)).toBeGreaterThanOrEqual(4.5)
    expect(pad.getAttribute('style')).toContain('var(--sheet-bg)')
    expect(el.innerHTML).not.toContain('#222222')
    expect(el.innerHTML).not.toMatch(/stroke="#fff/i)
    const naam = [...el.querySelectorAll('svg text')].at(-1)!
    expect(naam.getAttribute('style')).toContain('var(--sheet-ink)')
  })

  it.each([320, 600, 900])('op %i px: bij elk aantal onderdelen alleen nummers in het wiel, met de lijst altijd zichtbaar', (px) => {
    const herstel = mockBreedte(px)
    try {
      for (const n of [1, 2, 4, 10]) {
        const el = show(planMet(n))
        const nrs = Array.from({ length: n }, (_, i) => i + 1).join('')
        expect(el.querySelector('svg')!.textContent).toBe(nrs + 'Sam')
        expect(el.querySelector('button[aria-expanded]')).toBeNull()
        const alt = el.querySelector('ul.wiel-alt') as HTMLElement
        expect(alt.hidden).toBe(false)
        expect(alt.textContent).toContain(`${n}. Onderdeel ${n}`)
        expect(alt.textContent).toContain(`Doel nummer ${n}`)
        expect(alt.textContent).not.toContain('…')
      }
    } finally {
      herstel()
    }
  })

  it('breed en 5 of meer onderdelen: alleen nummers en de lijst altijd zichtbaar', () => {
    const herstel = mockBreedte(1366)
    try {
      const el = show(planMet(5))
      expect(el.querySelector('svg')!.textContent).toBe('12345Sam')
      expect(el.querySelector('button[aria-expanded]')).toBeNull()
      expect((el.querySelector('ul.wiel-alt') as HTMLElement).hidden).toBe(false)
    } finally {
      herstel()
    }
  })

  it('breed, 1 tot 4 onderdelen en een lange titel: de titel staat in de punt en past erin', () => {
    const herstel = mockBreedte(1366)
    try {
      for (const n of [1, 2, 3, 4]) {
        const titel = 'Samenwerking met de school en de buurt rond Wilhelmina'
        const punten = taartpunten(n)
        punten.forEach((p) => {
          const r = titelInPunt(titel, p.begin, p.eind, n)
          if (!r) return
          const [cx, cy] = tekstMidden(p.begin, p.eind, n)
          const w = Math.max(...r.regels.map((x) => x.length)) * r.grootte * 0.7
          expect(rechthoekInPunt(cx, cy, w, r.regels.length * r.grootte * 1.25, p.begin, p.eind)).toBe(true)
        })
        const p = planMet(n)
        p.aspects.forEach((a) => (a.title = titel))
        const el = show(p)
        const tekst = el.querySelector('svg')!.textContent!
        // Ofwel de titel (mogelijk afgekapt) in elke punt, ofwel overal nummers; nooit tekst buiten een punt.
        if (tekst === Array.from({ length: n }, (_, i) => i + 1).join('') + 'Sam') {
          expect((el.querySelector('ul.wiel-alt') as HTMLElement).hidden).toBe(false)
        } else {
          expect(tekst).toContain('Samenwerking')
        }
      }
      // Een korte titel past in elke punt van 1 tot 4.
      for (const n of [1, 2, 3, 4]) {
        for (const p of taartpunten(n)) expect(titelInPunt('Wonen', p.begin, p.eind, n)).not.toBeNull()
      }
    } finally {
      herstel()
    }
  })

  it('het nummer past in elke taartpunt voor 1 tot 12 onderdelen', () => {
    for (let n = 1; n <= 12; n++) {
      const g = nummerGrootte(n)
      const w = String(n).length * g * 0.7
      for (const p of taartpunten(n)) {
        const [cx, cy] = tekstMidden(p.begin, p.eind, n)
        expect(rechthoekInPunt(cx, cy + g * 0.35 - g * 0.5, w, g, p.begin, p.eind)).toBe(true)
      }
    }
  })

  it('een leeg plan toont de melding', () => {
    expect(show(emptyPlan()).textContent).toContain(t('weergaven.leeg'))
  })
})
