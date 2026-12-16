import { describe, expect, it } from 'vitest'
import { LevenswielView } from './LevenswielView'
import { maakDomRender } from './weergaven.test-hulp'
import { COLORS } from '../constants'
import { emptyPlan, newAspect } from '../model'
import { voorbeeldPlan } from '../voorbeeld'
import { t } from '../i18n'
import { contrast } from '../views/wielMaat'
import type { FamilyPlan } from '../types'

// #160, spec docs/specs/weergaven.md §5. Alleen verzonnen plannen.
const render = maakDomRender()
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
  it('toont per hoofdonderdeel een taartpunt met titel en doel', () => {
    const el = show(planMet(3))
    const svg = el.querySelector('svg')!
    expect(svg.querySelectorAll('path')).toHaveLength(3)
    const tekst = svg.textContent!
    for (let i = 1; i <= 3; i++) {
      expect(tekst).toContain(`Onderdeel ${i}`)
      expect(tekst).toContain(`Doel nummer ${i}`)
    }
  })

  it('zonder doel staat alleen de titel in de taartpunt', () => {
    const el = show(planMet(2, false))
    const tekst = el.querySelector('svg')!.textContent!
    expect(tekst).toContain('Onderdeel 1')
    expect(tekst).not.toContain('iets')
    expect(tekst).not.toContain(t('weergaven.wiel.geenDoel'))
  })

  it('de svg heeft role="img" en een naam; het alternatief bevat elk onderdeel met zijn volledig doel', () => {
    const lang = 'woord '.repeat(100).trim()
    const p = planMet(2)
    p.aspects[0].details = [{ ...p.aspects[0].details[0], content: `<p><strong>Doel:</strong> ${lang}</p>` }]
    const el = show(p)
    const svg = el.querySelector('svg')!
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toBe(t('weergaven.wiel.naam', { naam: 'Sam' }))
    // Afgekapt in de SVG, volledig in het alternatief.
    expect(svg.textContent).toContain('…')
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

  it('de knop klapt het alternatief open en dicht met aria-expanded', () => {
    const el = show(planMet(2))
    const knop = el.querySelector('button[aria-expanded]') as HTMLButtonElement
    const alt = el.querySelector('ul.wiel-alt') as HTMLElement
    const begin = knop.getAttribute('aria-expanded')
    expect(alt.hidden).toBe(begin === 'false')
  })

  it('heeft geen bewerkbaar veld, geen externe afbeelding en geen http-verwijzing', () => {
    const el = show(planMet(4))
    expect(el.querySelectorAll('input, textarea, select, [contenteditable]')).toHaveLength(0)
    expect(el.querySelectorAll('img')).toHaveLength(0)
    expect(el.innerHTML).not.toMatch(/https?:/)
  })

  it('op een smalle telefoon met veel onderdelen: genummerd wiel en altijd de volledige tekst', () => {
    const orig = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
    try {
      const el = show(planMet(10))
      expect(el.querySelector('svg')!.textContent).toContain('12345678910')
      expect(el.querySelector('button[aria-expanded]')).toBeNull()
      const alt = el.querySelector('ul.wiel-alt') as HTMLElement
      expect(alt.hidden).toBe(false)
      expect(alt.textContent).toContain('Doel nummer 10')
      expect(alt.textContent).not.toContain('…')
    } finally {
      window.matchMedia = orig
    }
  })

  it('een leeg plan toont de melding', () => {
    expect(show(emptyPlan()).textContent).toContain(t('weergaven.leeg'))
  })
})
