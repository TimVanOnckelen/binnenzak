import { describe, expect, it } from 'vitest'
import { KaartenView } from './KaartenView'
import { maakDomRender } from './weergaven.test-hulp'
import { emptyPlan } from '../model'
import { voorbeeldPlan } from '../voorbeeld'
import { t } from '../i18n'

// #160, spec docs/specs/weergaven.md §6.2 en §8. Alleen verzonnen plannen.
const render = maakDomRender()
const show = (plan = voorbeeldPlan()) => render(<KaartenView plan={plan} pageSize="A4" orientation="portrait" />)

describe('KaartenView', () => {
  it('toont elk onderdeel en subonderdeel in precies een kaart, in plan-volgorde', () => {
    const plan = voorbeeldPlan()
    const el = show(plan)
    const kaarten = [...el.querySelectorAll('ul.kaarten > li')]
    expect(kaarten).toHaveLength(plan.aspects.length)
    const verwacht = plan.aspects.flatMap((a) => [a.title, ...(a.subAspects ?? []).map((s) => s.title)])
    const koppen = [...el.querySelectorAll('h2.kaart-kop, h3.kaart-subkop')].map((h) => h.textContent)
    expect(koppen).toEqual(verwacht)
    plan.aspects.forEach((a, i) => {
      expect(kaarten[i].querySelector('h2')!.textContent).toBe(a.title)
      const subs = [...kaarten[i].querySelectorAll(':scope > ul > li > h3')].map((h) => h.textContent)
      expect(subs).toEqual((a.subAspects ?? []).map((s) => s.title))
    })
  })

  it('elke kaart heeft een kop en de subonderdelen zijn een lijst', () => {
    const el = show()
    for (const k of el.querySelectorAll('ul.kaarten > li')) expect(k.querySelector(':scope > h2')).not.toBeNull()
    const metSubs = el.querySelectorAll('li.kaart > ul.kaart-subs')
    expect(metSubs.length).toBeGreaterThan(0)
    for (const l of metSubs) expect(l.querySelectorAll(':scope > li').length).toBeGreaterThan(0)
  })

  it('toont de label en inhoud van de tekstblokken', () => {
    const el = show()
    expect(el.textContent).toContain(t('voorbeeld.thuis.situatie'))
    expect(el.querySelector('.kaart-label')).not.toBeNull()
  })

  it('heeft geen bewerkbaar veld', () => {
    const el = show()
    expect(el.querySelectorAll('input, textarea, select, [contenteditable], [draggable="true"]')).toHaveLength(0)
  })

  it('een leeg plan toont de melding en geen kaarten', () => {
    const el = show(emptyPlan())
    expect(el.textContent).toContain(t('weergaven.leeg'))
    expect(el.querySelector('.kaarten')).toBeNull()
  })
})
