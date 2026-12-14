import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SharedDeviceBadge } from './SharedDeviceBadge'
import { InfoDialog, type InfoTab } from './InfoDialog'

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

function render(node: React.ReactNode) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

/** Alles waarmee een gebruiker iets aan of uit zou kunnen zetten. */
const toggles = (el: HTMLElement) =>
  el.querySelectorAll('input[type="checkbox"], input[type="radio"], [role="switch"], [role="checkbox"], select')

describe('SharedDeviceBadge (#13)', () => {
  it('toont "Gedeeld toestel" als tekst, en de uitleg pas na een klik', () => {
    const el = render(<SharedDeviceBadge idleMinutes={15} />)
    const button = el.querySelector('button')!
    expect(button.textContent).toBe('Gedeeld toestel')
    expect(button.getAttribute('type')).toBe('button')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    const panel = el.querySelector(`#${CSS.escape(button.getAttribute('aria-controls')!)}`) as HTMLElement
    expect(panel.hidden).toBe(true)
    act(() => button.click())
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(panel.hidden).toBe(false)
    expect(panel.textContent).toContain('Je organisatie')
    expect(panel.textContent).toContain('na 15 minuten zonder activiteit')
  })

  it('sluit met Escape en zet de focus terug op de knop', () => {
    const el = render(<SharedDeviceBadge idleMinutes={1} />)
    const button = el.querySelector('button')!
    act(() => button.click())
    expect(el.textContent).toContain('na 1 minuut')
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
  })

  it('heeft geen schakelaar of checkbox: de gebruiker kan de modus niet uitzetten', () => {
    const el = render(<SharedDeviceBadge idleMinutes={15} />)
    act(() => el.querySelector('button')!.click())
    expect(toggles(el)).toHaveLength(0)
  })
})

describe('InfoDialog in de modus gedeeld toestel (#13)', () => {
  // jsdom kent showModal en close niet; de inhoud is wat we hier testen.
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open') }
  })

  it.each<InfoTab>(['privacy', 'cookies'])('%s: legt de modus uit, biedt "Afmelden en wissen", en geen schakelaar', (tab) => {
    const el = render(<InfoDialog tab={tab} onTab={() => {}} onClose={() => {}} onWipe={() => {}} shared={{ idleMinutes: 15 }} />)
    expect(el.textContent).toMatch(/gedeelde? toestel/)
    expect(el.textContent).not.toContain('bewaart je browser het plan in de')
    const knoppen = [...el.querySelectorAll('button')].map((b) => b.textContent)
    expect(knoppen).toContain('Afmelden en wissen')
    expect(knoppen).not.toContain('Gegevens van dit toestel wissen')
    expect(toggles(el)).toHaveLength(0)
  })

  it('privacy in de gewone modus zegt dat het toestel niet gedeeld is', () => {
    const el = render(<InfoDialog tab="privacy" onTab={() => {}} onClose={() => {}} onWipe={() => {}} />)
    expect(el.textContent).toContain('Dit toestel is niet ingesteld als gedeeld toestel.')
    expect([...el.querySelectorAll('button')].map((b) => b.textContent)).toContain('Gegevens van dit toestel wissen')
  })
})
