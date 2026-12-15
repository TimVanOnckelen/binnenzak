import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Kiesscherm } from './Kiesscherm'
import { t } from './i18n'
import { cleanup, click, render } from './test/render'

// #107 deel 1, shell.md §3.2, §9.3 K1 en K2.
let fetchSpy: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchSpy = vi.fn(() => Promise.reject(new Error('geen netwerk in deze test')))
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const knop = (c: HTMLElement, key: string) => c.querySelector<HTMLButtonElement>(`button[data-keuze="${key}"]`)!

describe('Kiesscherm', () => {
  it('K1: een h1 en beide keuzes, met hun uitleg', () => {
    const { container } = render(<Kiesscherm onGratis={() => {}} />)
    expect(container.querySelectorAll('h1')).toHaveLength(1)
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.kies.titel'))
    expect(knop(container, 'organisatie').textContent).toContain(t('shell.kies.organisatie'))
    expect(knop(container, 'gratis').textContent).toContain(t('shell.kies.gratis'))
    expect(container.textContent).toContain(t('shell.kies.organisatieUitleg'))
    expect(container.textContent).toContain(t('shell.kies.gratisUitleg'))
  })

  it('K1: "Aanmelden" is aria-disabled, focusbaar en zegt "binnenkort" als tekst', () => {
    const onGratis = vi.fn()
    const { container } = render(<Kiesscherm onGratis={onGratis} />)
    const org = knop(container, 'organisatie')
    expect(org.getAttribute('aria-disabled')).toBe('true')
    // Niet `disabled`: dan valt de knop uit de tabvolgorde en hoort een schermlezer "binnenkort" niet.
    expect(org.disabled).toBe(false)
    org.focus()
    expect(document.activeElement).toBe(org)
    // "binnenkort" is tekst in de knop, dus deel van de toegankelijke naam (niet alleen visueel).
    expect(org.textContent).toContain(t('shell.kies.binnenkort'))
    expect(org.querySelector('[aria-hidden]')).toBeNull()
    expect(org.textContent!.startsWith(t('shell.kies.organisatie'))).toBe(true)
    click(org)
    expect(onGratis).not.toHaveBeenCalled()
  })

  it('K2: "Gratis" roept de keuze op, zonder enig netwerkverzoek', () => {
    const onGratis = vi.fn()
    const { container } = render(<Kiesscherm onGratis={onGratis} />)
    click(knop(container, 'gratis'))
    expect(onGratis).toHaveBeenCalledTimes(1)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('met het toetsenbord: Enter en Space op "Gratis" kiezen (native knop)', () => {
    const onGratis = vi.fn()
    const { container } = render(<Kiesscherm onGratis={onGratis} />)
    const gratis = knop(container, 'gratis')
    expect(gratis.tagName).toBe('BUTTON')
    expect(gratis.getAttribute('type')).toBe('button')
    // jsdom zet een toets niet om in een klik; de native <button> doet dat in de browser (e2e T3).
    act(() => gratis.click())
    expect(onGratis).toHaveBeenCalledTimes(1)
  })

  it('in shared: een melding dat de keuze niet bewaard blijft', () => {
    const { container } = render(<Kiesscherm onGratis={() => {}} shared />)
    expect(container.textContent).toContain(t('shell.kies.gedeeld'))
    cleanup()
    const r = render(<Kiesscherm onGratis={() => {}} />)
    expect(r.container.textContent).not.toContain(t('shell.kies.gedeeld'))
  })

  it('na Alles wissen: de melding als status en de focus op de titel; zonder melding geen focus', () => {
    const { container } = render(<Kiesscherm onGratis={() => {}} melding={t('shell.inst.wissenGelukt')} />)
    expect(container.querySelector('[role="status"]')!.textContent).toBe(t('shell.inst.wissenGelukt'))
    expect(document.activeElement).toBe(container.querySelector('h1'))
    cleanup()
    const r = render(<Kiesscherm onGratis={() => {}} />)
    expect(r.container.querySelector('[role="status"]')).toBeNull()
    expect(document.activeElement).not.toBe(r.container.querySelector('h1'))
  })

  it('alle zichtbare tekst komt uit i18n', () => {
    const { container } = render(<Kiesscherm onGratis={() => {}} />)
    const verwacht = [
      t('shell.naam'),
      t('shell.kies.titel'),
      t('shell.kies.organisatie'),
      t('shell.kies.organisatieUitleg'),
      t('shell.kies.binnenkort'),
      t('shell.kies.gratis'),
      t('shell.kies.gratisUitleg'),
    ].join('')
    expect(container.textContent).toBe(verwacht)
  })

  it('geen merknaam van een cloud behalve "Microsoft 365"', () => {
    const { container } = render(<Kiesscherm onGratis={() => {}} />)
    const tekst = container.textContent!.replace(/Microsoft 365/g, '')
    expect(tekst).not.toMatch(/Microsoft|Google|OneDrive|SharePoint|Dropbox|iCloud|Azure|Entra/i)
  })
})
