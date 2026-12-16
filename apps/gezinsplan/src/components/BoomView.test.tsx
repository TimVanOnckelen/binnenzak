import { afterEach, describe, expect, it, vi } from 'vitest'
import appCss from '../app.css?raw'
import { BoomView } from './BoomView'
import { maakDomRender } from './weergaven.test-hulp'
import { COLORS } from '../constants'
import { emptyPlan, newAspect } from '../model'
import { voorbeeldPlan } from '../voorbeeld'
import { t } from '../i18n'
import { boomMaat } from '../views/boomMaat'
import { deriveViewModel } from '../views/model'
import type { FamilyPlan } from '../types'

// #159, spec docs/specs/weergaven.md §6.1 en §8. Alle plannen zijn verzonnen.
const tokens = import.meta.glob<string>('../../../../packages/ui/src/tokens.css', { query: '?raw', import: 'default', eager: true })
const render = maakDomRender()
const show = (plan: FamilyPlan) => render(<BoomView plan={plan} pageSize="A4" orientation="portrait" />)

const grootPlan = (hoofd: number, subs: number): FamilyPlan => {
  const p = emptyPlan()
  p.familyMember.name = 'Sam'
  p.aspects = Array.from({ length: hoofd }, (_, i) => {
    const a = newAspect(`Onderdeel ${i + 1}`, COLORS[i % COLORS.length], ['<p><strong>Doel:</strong> iets</p>'])
    a.subAspects = Array.from({ length: subs }, (_, j) => newAspect(`Sub ${i + 1}.${j + 1}`, COLORS[(i + j) % COLORS.length], []))
    return a
  })
  return p
}

describe('BoomView', () => {
  it('toont elk onderdeel en subonderdeel van het voorbeeldplan in plan-volgorde, en geen andere titels', () => {
    const plan = voorbeeldPlan()
    const el = show(plan)
    const verwacht = plan.aspects.flatMap((a) => [a.title, ...(a.subAspects ?? []).map((s) => s.title)])
    const getoond = [...el.querySelectorAll('.boom-doos')].map((d) => d.textContent)
    expect(getoond).toEqual(verwacht)
    // Alleen titels: geen tekstblokken uit de inhoud in de boom.
    expect(el.textContent).not.toContain(t('voorbeeld.thuis.situatie'))
  })

  it('is een geneste lijst in leesvolgorde en de verbindingslijnen zijn aria-hidden', () => {
    const plan = voorbeeldPlan()
    const el = show(plan)
    const wortel = el.querySelector('ol.boom-wortel')!
    expect(wortel.getAttribute('aria-label')).toBe(t('weergaven.boom.lijst', { naam: plan.familyMember.name }))
    expect(el.querySelector('.boom-persoon')!.textContent).toBe(plan.familyMember.name)
    // De hoofdonderdelen staan in een lijst in het kind; de subonderdelen in een lijst in hun onderdeel.
    const hoofd = wortel.querySelectorAll(':scope > li > ol.boom-hoofd > li')
    expect(hoofd).toHaveLength(plan.aspects.length)
    plan.aspects.forEach((a, i) => {
      expect(hoofd[i].querySelector(':scope > .boom-doos')!.textContent).toBe(a.title)
      const subs = hoofd[i].querySelectorAll(':scope > ol > li > .boom-doos')
      expect([...subs].map((s) => s.textContent)).toEqual((a.subAspects ?? []).map((s) => s.title))
    })
    const lijnen = el.querySelectorAll('.boom-lijn')
    expect(lijnen.length).toBeGreaterThan(plan.aspects.length)
    for (const l of lijnen) {
      expect(l.getAttribute('aria-hidden')).toBe('true')
      expect(l.textContent).toBe('')
    }
  })

  it('zet role="list" op elke ol, zodat list-style: none de lijstsemantiek niet kost (VoiceOver, Safari)', () => {
    const el = show(voorbeeldPlan())
    const lijsten = el.querySelectorAll('ol')
    // Wortel, hoofdonderdelen en minstens één lijst met subonderdelen.
    expect(lijsten.length).toBeGreaterThan(2)
    for (const ol of lijsten) expect(ol.getAttribute('role')).toBe('list')
  })

  describe('scrollvlak', () => {
    afterEach(() => vi.unstubAllGlobals())
    const metBreedte = (breed: boolean) =>
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: breed && q.includes('961'), addEventListener() {}, removeEventListener() {} }))

    it('is boven 960 px een focusbare region met een naam uit i18n', () => {
      metBreedte(true)
      const plan = voorbeeldPlan()
      const pane = show(plan).querySelector('.view-pane')!
      expect(pane.getAttribute('role')).toBe('region')
      expect(pane.getAttribute('tabindex')).toBe('0')
      expect(pane.getAttribute('aria-label')).toBe(t('weergaven.boom.vlak', { naam: plan.familyMember.name }))
    })

    it('is onder 960 px geen tabstop: de pagina scrolt dan zelf', () => {
      metBreedte(false)
      const pane = show(voorbeeldPlan()).querySelector('.view-pane')!
      expect(pane.hasAttribute('tabindex')).toBe(false)
      expect(pane.hasAttribute('role')).toBe(false)
    })
  })

  it('heeft geen bewerkbaar veld en geen bediening', () => {
    const el = show(voorbeeldPlan())
    expect(el.querySelector('input, textarea, select, [contenteditable], button, [draggable="true"], [tabindex]:not(.view-pane)')).toBeNull()
  })

  it('toont een plan zonder onderdelen met de naam en de melding, zonder lijst van onderdelen', () => {
    const p = emptyPlan()
    const el = show(p)
    expect(el.textContent).toContain(t('weergaven.zonderNaam'))
    expect(el.textContent).toContain(t('weergaven.leeg'))
    expect(el.querySelector('.boom-hoofd')).toBeNull()
  })

  it('gebruikt een onbetrouwbare kleur nooit in een stijl en toont een onveilige foto niet', () => {
    const p = grootPlan(1, 0)
    p.aspects[0].color = 'red; background: url(https://tracker.example/x)'
    p.familyMember.photo = 'https://tracker.example/foto.jpg'
    const el = show(p)
    expect(el.innerHTML).not.toContain('tracker.example')
    expect(el.querySelector('img')).toBeNull()
  })

  it('geeft de kleur van een onderdeel enkel als eigenschap voor de rand door, niet als achtergrond', () => {
    const el = show(grootPlan(2, 1))
    for (const li of el.querySelectorAll<HTMLElement>('.boom-knoop')) {
      expect(li.style.getPropertyValue('--kleur')).toMatch(/^#[0-9a-f]{6}$/i)
      expect(li.style.backgroundColor).toBe('')
    }
    const boomCss = appCss.slice(appCss.indexOf('Weergaven Boom en Tabel'))
    // De kleur komt alleen in border-top; nergens in een background of color.
    const declaraties = boomCss.split(/[;{}]/).map((d) => d.trim()).filter((d) => d.includes('var(--kleur'))
    expect(declaraties.length).toBeGreaterThan(0)
    for (const d of declaraties) expect(d).toMatch(/^border(-top|-left)?:/)
    // Geen losse hex als terugval: de terugval is een token.
    expect(appCss).not.toMatch(/#777777/i)
  })
})

describe('boomMaat: past op papier (geometrie)', () => {
  it('een plan met 6 onderdelen met elk 3 subonderdelen past binnen 210 x 297 mm', () => {
    const maat = boomMaat(deriveViewModel(grootPlan(6, 3)), 'A4', 'portrait')
    expect(maat.kolommen).toBe(6)
    expect(maat.rijen).toBe(1)
    expect(maat.breedte).toBeLessThanOrEqual(210 - 2 * 8)
    expect(maat.hoogte).toBeLessThanOrEqual(297 - 2 * 8)
  })

  it('ook met lange titels van twee regels blijft het binnen het blad', () => {
    const p = grootPlan(6, 3)
    p.aspects.forEach((a) => {
      a.title = 'Gezondheid en welzijn thuis'
      a.subAspects!.forEach((s) => (s.title = 'Slapen en eten op vaste tijden'))
    })
    const maat = boomMaat(deriveViewModel(p), 'A4', 'portrait')
    expect(maat.hoogte).toBeLessThanOrEqual(297 - 2 * 8)
  })

  it('meer dan 6 hoofdonderdelen slaan om naar een volgende rij, zonder iets weg te laten', () => {
    const maat = boomMaat(deriveViewModel(grootPlan(7, 1)), 'A4', 'portrait')
    expect(maat.kolommen).toBe(6)
    expect(maat.rijen).toBe(2)
    const el = show(grootPlan(7, 1))
    expect(el.querySelectorAll('.boom-doos')).toHaveLength(14)
  })
})

describe('contrast van tekst in de boom en de tabel', () => {
  const css = Object.values(tokens)[0]
  it('leest de echte tokens', () => expect(css).toContain('--sheet-ink'))
  const vars = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]))
  const blok = (marker: string) => {
    const start = css.indexOf(marker)
    return css.slice(start, css.indexOf('}', start))
  }
  const lum = (hex: string) => {
    const h = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }
  const licht = vars(blok(':root {'))
  const donker = { ...licht, ...vars(blok(":root[data-theme='dark'] {")) }

  for (const [naam, thema] of [['licht', licht], ['donker', donker]] as const) {
    it(`tekst op een onderdeel haalt 4,5:1 in het ${naam} thema: de doos heeft het blad als vlak en geen kleur erachter`, () => {
      expect(contrast(thema['sheet-ink'], thema['sheet-bg'])).toBeGreaterThanOrEqual(4.5)
      // De kleur is alleen een rand (zie de test hierboven): de tekst staat dus altijd op het blad, welke kleur het onderdeel ook heeft.
      expect(thema['sheet-bg']).toBeTruthy()
    })
  }
})

describe('kleur: terugval', () => {
  it('valt bij een ongeldige kleur terug op een token en nooit op een losse hex', async () => {
    const { veiligeKleur } = await import('./kleur')
    expect(veiligeKleur('#aabbcc')).toBe('#aabbcc')
    expect(veiligeKleur('rood')).toBe('var(--sheet-line-soft)')
    expect(Object.values(tokens)[0]).toContain('--sheet-line-soft')
  })
})
