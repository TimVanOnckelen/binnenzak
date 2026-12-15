import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { StartScreen, type StartScreenProps, type StorageKind } from './StartScreen'

// #104: het startscherm met de drie regels per modus (spec startscherm §2 en §3).

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
})

const noop = () => {}
const last = { key: '5b3b1f0e-4c1a-4b7e-9d3a-2f6a1c1e0a11', at: '2026-12-15T10:30:00.000Z', title: 'Mika' }

function render(props: Partial<StartScreenProps> & { storage: StorageKind }) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(
    <StartScreen lastPlan={null} onNew={noop} onOpen={noop} onExample={noop} onContinue={noop} onClearList={noop} {...props} />,
  ))
  return host
}

const rules = (el: HTMLElement) => [...el.querySelectorAll('.start-rules li')].map((li) => li.textContent)
const labels = (el: HTMLElement) => [...el.querySelectorAll('button')].map((b) => b.textContent)

describe('StartScreen: illustratie (#135)', () => {
  it('is decoratief: verborgen voor schermlezers en niet in de tabvolgorde', () => {
    const el = render({ storage: 'lokaal' })
    const svg = el.querySelector('svg.start-art')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.hasAttribute('tabindex')).toBe(false)
    expect(svg.hasAttribute('role')).toBe(false)
    expect(svg.querySelector('title, desc, a, button')).toBeNull()
    expect(svg.querySelector('image, [href], [src]')).toBeNull()
  })
})

describe('StartScreen: linkerpaneel (#135)', () => {
  it('toont label, h1 en uitleg in het paneel', () => {
    const el = render({ storage: 'lokaal' })
    const paneel = el.querySelector('.start-panel')!
    expect(paneel.querySelector('.start-label')!.textContent).toBe('Gezinsplan')
    expect(el.querySelectorAll('h1')).toHaveLength(1)
    expect(paneel.querySelector('h1')!.textContent).toBe('Wat in je binnenzak zit, is van jou.')
    expect(paneel.textContent).toContain('Nooit bij ons.')
  })

  it('gebruikt het briefje-token in de illustratie', () => {
    const el = render({ storage: 'lokaal' })
    expect(el.querySelector('svg.start-art [fill="var(--briefje)"]')).not.toBeNull()
    expect(el.querySelector('svg.start-art [fill="#ffffff"]')).toBeNull()
  })
})

describe('StartScreen: waar het plan staat', () => {
  it('lokaal en cloud: de badge en een korte zin, geen lijst met regels', () => {
    for (const storage of ['lokaal', 'cloud'] as const) {
      const el = render({ storage })
      expect(el.querySelector('.start-rules')).toBeNull()
      expect(el.querySelector('.storage-badge')!.textContent).toContain('Op dit toestel')
      expect(el.querySelector('.start-opslag-zin')!.textContent).toBe('Niets gaat naar binnenzak. Bewaar je plan ook als bestand.')
      act(() => root?.unmount())
      host.remove()
    }
  })

  it('gedeeld toestel, met de duur uit de modus', () => {
    expect(rules(render({ storage: 'gedeeld', idleMinutes: 10 }))).toEqual([
      'Dit is een gedeeld toestel: je plan blijft alleen in dit tabblad.',
      'Niets gaat naar binnenzak: wij kunnen je plan niet zien.',
      'Alles wordt gewist als je afmeldt, na 10 minuten zonder activiteit of als je het tabblad sluit. Bewaar je plan als bestand als je het later nog nodig hebt.',
    ])
  })
})

describe('StartScreen: keuzes', () => {
  it('heeft een main met de titel van de keuzes, zonder focus bij het laden, en de keuzes in de volgorde van de spec', () => {
    const el = render({ storage: 'lokaal', lastPlan: last })
    expect(el.querySelectorAll('main')).toHaveLength(1)
    const titel = el.querySelector('h2.start-title')!
    expect(titel.textContent).toBe('Waar wil je mee beginnen?')
    expect(document.activeElement).not.toBe(titel)
    expect(labels(el).slice(0, 4).map((l) => l?.replace(/,.*$/, ''))).toEqual([
      expect.stringContaining('Verder met je laatste plan'),
      'Nieuw plan',
      'Plan openen (bestand)',
      'Voorbeeld bekijken',
    ])
  })

  it('zet de focus op de titel als het scherm via het menu opent', () => {
    const el = render({ storage: 'lokaal', onBack: noop })
    expect(document.activeElement).toBe(el.querySelector('h2.start-title'))
  })

  it('maakt "Nieuw plan" de primaire knop zonder laatste plan', () => {
    const el = render({ storage: 'lokaal' })
    expect(el.querySelector('.start-primary button')!.textContent).toBe('Nieuw plan')
    act(() => root?.unmount())
    host.remove()
    const met = render({ storage: 'lokaal', lastPlan: last })
    expect(met.querySelector('.start-primary button')!.textContent).toContain('Verder met')
  })

  it('toont "Verder" alleen met een verwijzing, met de titel en het tijdstip als zichtbare tekst', () => {
    expect(labels(render({ storage: 'lokaal' })).join()).not.toContain('Verder')
    act(() => root?.unmount())
    host.remove()
    const el = render({ storage: 'lokaal', lastPlan: last })
    const verder = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Verder'))!
    expect(verder.textContent).toContain('Mika, laatst geopend op')
    expect(verder.getAttribute('title')).toBeNull()
    expect(verder.hasAttribute('aria-describedby')).toBe(false)
    expect(document.title).not.toContain('Mika')
  })

  it('toont zonder titel alleen het tijdstip', () => {
    const el = render({ storage: 'lokaal', lastPlan: { ...last, title: '' } })
    expect(el.querySelector('.start-detail')!.textContent).toMatch(/^Laatst geopend op /)
  })

  it('toont "Verder" nooit op een gedeeld toestel, ook niet met een verwijzing', () => {
    const el = render({ storage: 'gedeeld', lastPlan: last })
    expect(labels(el).join()).not.toContain('Verder')
    expect(el.textContent).not.toContain('Mika')
    expect(el.textContent).not.toContain('recent')
    expect(labels(el)).not.toContain('Lijst met recente plannen wissen')
  })

  it('roept de juiste handler aan', () => {
    const h = { onNew: vi.fn(), onOpen: vi.fn(), onExample: vi.fn(), onContinue: vi.fn(), onClearList: vi.fn(), onBack: vi.fn() }
    const el = render({ storage: 'lokaal', lastPlan: last, ...h })
    const click = (text: string) => act(() => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!.click())
    click('Nieuw plan')
    click('Plan openen')
    click('Voorbeeld bekijken')
    click('Verder met')
    click('Lijst met recente')
    click('Terug naar je plan')
    for (const fn of Object.values(h)) expect(fn).toHaveBeenCalledTimes(1)
  })

  it('zegt dat de verwijzing weg is', () => {
    const el = render({ storage: 'lokaal', lastPlanGone: true })
    expect(el.querySelector('[role="status"]')!.textContent).toContain('staat niet meer op dit toestel')
  })

  it('zet nieuw en voorbeeld uit zonder bewerkrecht', () => {
    const el = render({ storage: 'lokaal', canCreate: false })
    const disabled = [...el.querySelectorAll('button')].filter((b) => b.disabled).map((b) => b.textContent)
    expect(disabled).toEqual(['Nieuw plan', 'Voorbeeld bekijken'])
  })

  // WCAG 2.4.3: een knop die verdwijnt terwijl ze de focus heeft, laat de focus niet op <body> vallen.
  const rerender = (props: Partial<StartScreenProps>) =>
    act(() => root!.render(
      <StartScreen storage="lokaal" lastPlan={null} onNew={noop} onOpen={noop} onExample={noop} onContinue={noop} onClearList={noop} {...props} />,
    ))
  const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!

  it('zet de focus op de titel als "Lijst wissen" verdwijnt terwijl ze de focus heeft', () => {
    const el = render({ storage: 'lokaal', lastPlan: last })
    button(el, 'Lijst met recente').focus()
    rerender({ lastPlan: null })
    expect(document.activeElement).toBe(el.querySelector('h2.start-title'))
  })

  it('zet de focus op de titel als "Verder" mislukt en verdwijnt', () => {
    const el = render({ storage: 'lokaal', lastPlan: last })
    button(el, 'Verder met').focus()
    rerender({ lastPlan: null, lastPlanGone: true })
    expect(document.activeElement).toBe(el.querySelector('h2.start-title'))
  })

  it('laat de focus staan als een andere knop ze heeft', () => {
    const el = render({ storage: 'lokaal', lastPlan: last })
    button(el, 'Plan openen').focus()
    rerender({ lastPlan: null })
    expect(document.activeElement).toBe(button(el, 'Plan openen'))
  })
})

describe('StartScreen: live region (WCAG 4.1.3)', () => {
  it('staat er altijd, ook leeg, en krijgt alleen de tekst erbij', () => {
    const el = render({ storage: 'lokaal' })
    const region = el.querySelector('[role="status"]')!
    expect(region).not.toBeNull()
    expect(region.textContent).toBe('')
    act(() => root!.render(
      <StartScreen lastPlan={null} lastPlanGone onNew={noop} onOpen={noop} onExample={noop} onContinue={noop} onClearList={noop} storage="lokaal" />,
    ))
    expect(el.querySelector('[role="status"]')).toBe(region)
    expect(region.textContent).toContain('staat niet meer op dit toestel')
  })
})
