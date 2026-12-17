// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { PresentationFrame, type PresentationFrameTexts } from './index'

// #174: het presentatiekader, getest in het pakket met dummyteksten en fictieve stappen.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

const texts: PresentationFrameTexts = {
  title: 'Kader',
  showSensitive: 'Toon gevoelig',
  smallerLabel: 'Kleiner',
  largerLabel: 'Groter',
  stop: 'Stop',
  content: 'Inhoud',
  empty: 'Niets',
  navigation: 'Navigatie',
  previous: 'Vorige',
  next: 'Volgende',
  step: (nu, totaal) => `Stap ${nu} van ${totaal}`,
  keys: 'Toetsen',
}

let root: Root | undefined
let host: HTMLElement
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

function show(count: number, onClose = () => {}) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <PresentationFrame
        count={count}
        texts={texts}
        onClose={onClose}
        sensitiveTitle="Geheim"
        renderStep={(i, gevoelig) => <p>{`Stap-inhoud ${i}${gevoelig ? ' MET-NAAM' : ''}`}</p>}
      />,
    ),
  )
}
const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })))
const text = () => host.textContent ?? ''
const touch = (type: string, x: number, y: number) => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  const point = { clientX: x, clientY: y }
  Object.assign(e, { touches: type === 'touchend' ? [] : [point], changedTouches: [point] })
  act(() => void host.querySelector('main')!.dispatchEvent(e))
}

describe('PresentationFrame', () => {
  it('is een modale dialoog met de focus erin', () => {
    show(3)
    const d = host.querySelector('[role="dialog"]') as HTMLElement
    expect(d.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(d)
    expect(text()).toContain('Stap 1 van 3')
  })

  it('bladert met de pijltjes en begrenst aan begin en einde', () => {
    show(3)
    key('ArrowLeft')
    expect(text()).toContain('Stap-inhoud 0')
    key('ArrowRight')
    expect(text()).toContain('Stap-inhoud 1')
    key('ArrowRight')
    key('ArrowRight')
    expect(text()).toContain('Stap-inhoud 2')
    expect(text()).toContain('Stap 3 van 3')
    key('Home')
    expect(text()).toContain('Stap 1 van 3')
    key('End')
    expect(text()).toContain('Stap 3 van 3')
  })

  it('sluit met Esc en met de stopknop', () => {
    const onClose = vi.fn()
    show(2, onClose)
    key('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    const stop = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Stop')!
    act(() => stop.click())
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('geeft Esc niet door als er een modale dialoog open staat bovenop', () => {
    const onClose = vi.fn()
    show(2, onClose)
    const d = document.createElement('dialog')
    d.setAttribute('open', '')
    document.body.append(d)
    key('Escape')
    d.remove()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('bladert met de knoppen (touch) en met een veeg', () => {
    show(3)
    const next = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Volgende')!
    act(() => next.click())
    expect(text()).toContain('Stap-inhoud 1')
    touch('touchstart', 300, 100)
    touch('touchend', 100, 110)
    expect(text()).toContain('Stap-inhoud 2')
    touch('touchstart', 100, 100)
    touch('touchend', 300, 100)
    expect(text()).toContain('Stap-inhoud 1')
    // Een korte of overwegend verticale veeg bladert niet.
    touch('touchstart', 100, 100)
    touch('touchend', 130, 100)
    touch('touchstart', 100, 100)
    touch('touchend', 200, 400)
    expect(text()).toContain('Stap-inhoud 1')
  })

  it('toont gevoelige inhoud pas na de keuze van de gebruiker en bewaart die niet', () => {
    show(1)
    expect(text()).not.toContain('Geheim')
    expect(text()).not.toContain('MET-NAAM')
    const box = host.querySelector('input[type="checkbox"]') as HTMLInputElement
    act(() => box.click())
    expect(text()).toContain('Geheim')
    expect(text()).toContain('Stap-inhoud 0 MET-NAAM')
  })

  it('houdt Tab binnen het kader', () => {
    show(2)
    const d = host.querySelector('[role="dialog"]') as HTMLElement
    const knoppen = d.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')
    const laatste = knoppen[knoppen.length - 1]
    laatste.focus()
    const e = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => void laatste.dispatchEvent(e))
    expect(e.defaultPrevented).toBe(true)
    expect(d.contains(document.activeElement)).toBe(true)
  })

  it('toont de lege tekst zonder stappen', () => {
    show(0)
    expect(text()).toContain('Niets')
    expect(text()).toContain('Stap 0 van 0')
  })
})
