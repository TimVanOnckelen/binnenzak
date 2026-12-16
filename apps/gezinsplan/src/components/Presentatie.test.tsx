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
})

