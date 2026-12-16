import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Presentatie } from './Presentatie'
import { maakDomRender } from './weergaven.test-hulp'
import type { FamilyPlan } from '../types'

const IMG = '<img src="data:image/png;base64,AAAA" alt="foto">'
const plan: FamilyPlan = {
  id: 'p',
  familyMember: { id: 'm', name: 'Geheime Sam', photo: 'data:image/png;base64,AAAA' },
  aspects: [
    { id: 'a1', title: 'Thuis', color: '#f00', details: [{ id: 'd1', content: `<p>Eerste tekst</p>${IMG}` }] },
    { id: 'a2', title: 'School', color: '#0f0', details: [{ id: 'd2', content: '<p>Tweede tekst</p>' }] },
    { id: 'a3', title: 'Vrije tijd', color: '#00f', details: [{ id: 'd3', content: '<p>Derde tekst</p>' }] },
  ],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

const render = maakDomRender()
const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })))
/** Tab op het actieve element, zoals de browser het afvuurt (bubbelt naar de dialoog). Geeft terug of de standaardactie tegengehouden werd. */
const tab = (shift = false) => {
  let prevented = false
  act(() => {
    const ev = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true })
    ;(document.activeElement ?? document.body).dispatchEvent(ev)
    prevented = ev.defaultPrevented
  })
  return prevented
}

/** jsdom kent geen layout: geef .pres-main een vaste hoogte en inhoud die niet past (A+ met lange tekst). */
function maakScrollbaar(main: HTMLElement, scrollHeight = 2000, clientHeight = 500) {
  let top = 0
  Object.defineProperty(main, 'scrollHeight', { configurable: true, get: () => scrollHeight })
  Object.defineProperty(main, 'clientHeight', { configurable: true, get: () => clientHeight })
  Object.defineProperty(main, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (v: number) => {
      top = Math.min(Math.max(v, 0), scrollHeight - clientHeight)
    },
  })
}

describe('Presentatie', () => {
  it('verbergt naam en afbeeldingen standaard, ook in de DOM', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    expect(host.textContent).toContain('Eerste tekst')
    expect(host.textContent).not.toContain('Geheime Sam')
    expect(host.querySelector('img')).toBeNull()
  })

  it('toont naam en afbeeldingen pas na een bewuste keuze', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const box = host.querySelector<HTMLInputElement>('input[type=checkbox]')!
    expect(box.checked).toBe(false)
    act(() => box.click())
    expect(host.textContent).toContain('Geheime Sam')
    expect(host.querySelector('img')).not.toBeNull()
  })

  it('bladert met pijltjes, PageDown/PageUp (clicker), Home en End', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const stap = () => host.querySelector('.pres-stap')!.textContent
    expect(stap()).toBe('Domein 1 van 3')
    key('PageDown')
    expect(host.textContent).toContain('Tweede tekst')
    key('ArrowRight')
    expect(stap()).toBe('Domein 3 van 3')
    key('PageDown')
    expect(stap()).toBe('Domein 3 van 3')
    key('PageUp')
    expect(stap()).toBe('Domein 2 van 3')
    key('Home')
    expect(stap()).toBe('Domein 1 van 3')
    key('End')
    expect(stap()).toBe('Domein 3 van 3')
    key(' ')
    expect(stap()).toBe('Domein 3 van 3')
  })

  it('stopt met Escape en met de knop', () => {
    const onClose = vi.fn()
    const host = render(<Presentatie plan={plan} onClose={onClose} />)
    key('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => host.querySelector<HTMLButtonElement>('.pres-bar .btn-primary, .pres-bar button:last-child')!.click())
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('heeft dialoogsemantiek en focus bij het openen', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const d = host.querySelector('[role=dialog]')!
    expect(d.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(d)
  })

  it('scrolt met pijl omlaag, Page Down en Spatie eerst door een lang domein en bladert pas aan het einde (WCAG 2.1.1)', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const stap = () => host.querySelector('.pres-stap')!.textContent
    const main = host.querySelector<HTMLElement>('.pres-main')!
    maakScrollbaar(main)
    key('ArrowDown')
    expect(stap()).toBe('Domein 1 van 3')
    expect(main.scrollTop).toBeGreaterThan(0)
    key('PageDown')
    key(' ')
    key('PageDown')
    key('PageDown')
    expect(main.scrollTop).toBe(1500) // onderaan
    expect(stap()).toBe('Domein 1 van 3')
    key('PageDown')
    expect(stap()).toBe('Domein 2 van 3')
    expect(main.scrollTop).toBe(0) // een nieuw domein begint bovenaan
    // Omhoog: eerst terugscrollen, aan de bovenkant pas terugbladeren.
    key('PageDown')
    expect(main.scrollTop).toBeGreaterThan(0)
    key('PageUp')
    expect(main.scrollTop).toBe(0)
    expect(stap()).toBe('Domein 2 van 3')
    key('ArrowUp')
    expect(stap()).toBe('Domein 1 van 3')
  })

  it('bladert met links en rechts altijd meteen, ook als er nog te scrollen valt', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const stap = () => host.querySelector('.pres-stap')!.textContent
    maakScrollbaar(host.querySelector<HTMLElement>('.pres-main')!)
    key('ArrowRight')
    expect(stap()).toBe('Domein 2 van 3')
    key('ArrowLeft')
    expect(stap()).toBe('Domein 1 van 3')
  })

  it('heeft een focusbaar inhoudsvlak met een naam, zodat je erin kunt scrollen', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const main = host.querySelector<HTMLElement>('.pres-main')!
    expect(main.tabIndex).toBe(0)
    expect(main.getAttribute('aria-label')).toBeTruthy()
  })

  it('houdt de focus op Volgende en A+ aan de grens: aria-disabled in plaats van disabled (WCAG 2.4.3)', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const knop = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label)!
    const volgende = knop('Volgende')
    volgende.focus()
    act(() => volgende.click())
    act(() => volgende.click())
    expect(host.querySelector('.pres-stap')!.textContent).toBe('Domein 3 van 3')
    expect(volgende.disabled).toBe(false)
    expect(volgende.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(volgende)
    act(() => volgende.click())
    expect(host.querySelector('.pres-stap')!.textContent).toBe('Domein 3 van 3')
    expect(knop('Vorige').getAttribute('aria-disabled')).toBe('false')

    const groter = knop('A+ groter lettertype')
    groter.focus()
    act(() => groter.click())
    act(() => groter.click())
    act(() => groter.click())
    expect(host.querySelector('.presentatie')!.classList.contains('pres-size-4')).toBe(true)
    expect(groter.disabled).toBe(false)
    expect(groter.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(groter)
    expect(host.querySelectorAll('.presentatie button[disabled]').length).toBe(0)
  })

  it('houdt Tab binnen de presentatie (focusval)', () => {
    const host = render(<Presentatie plan={plan} onClose={() => {}} />)
    const dialog = host.querySelector<HTMLElement>('[role=dialog]')!
    const items = [...dialog.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]')]
    const first = items[0]
    const last = items[items.length - 1]
    last.focus()
    expect(tab()).toBe(true)
    expect(document.activeElement).toBe(first)
    expect(tab(true)).toBe(true)
    expect(document.activeElement).toBe(last)
    // Vanaf de dialoog zelf (focus bij het openen) gaat Shift+Tab ook naar het laatste element.
    dialog.focus()
    expect(tab(true)).toBe(true)
    expect(document.activeElement).toBe(last)
    // Tussenin laat de val de browser gewoon zijn werk doen.
    first.focus()
    expect(tab()).toBe(false)
  })

  it('laat Escape en de pijltjes aan een open modale dialoog erboven (ADR-0007)', () => {
    const onClose = vi.fn()
    const host = render(<Presentatie plan={plan} onClose={onClose} />)
    const dlg = document.createElement('dialog')
    dlg.setAttribute('open', '')
    document.body.append(dlg)
    try {
      key('ArrowRight')
      key('Escape')
      expect(onClose).not.toHaveBeenCalled()
      expect(host.textContent).toContain('Eerste tekst')
    } finally {
      dlg.remove()
    }
    key('ArrowRight')
    expect(host.textContent).toContain('Tweede tekst')
    key('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
