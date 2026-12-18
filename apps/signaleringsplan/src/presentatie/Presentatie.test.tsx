import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import appCss from '../app.css?raw'
import uiCss from '../../../../packages/ui/src/ui.css?raw'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { fixture } from '../../../../packages/core/src/testkit'
import { openText } from '../format/signaleringsplan'
import { t } from '../i18n'
import { Presentatie } from './Presentatie'

/* #183: presentatiemodus. Inhoud per fase, bediening, live-aankondiging, privacy en geen opslag of netwerk. */

let root: Root | undefined
let host: HTMLElement
const lang = openText(fixture('signaleringsplan/geldig/lang.binnenzak').text).plan
const volledig = openText(fixture('signaleringsplan/geldig/volledig.binnenzak').text).plan

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function toon(plan = lang, onClose: () => void = () => {}) {
  root = createRoot(host)
  act(() => root!.render(<Presentatie plan={plan} onClose={onClose} />))
}
const toets = (key: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
const klik = (label: string) => act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label)!.click())
const status = () => host.querySelector('[role="status"]')!.textContent

describe('slides', () => {
  it('begint met een overzicht van alle fasen met naam en pictogram', () => {
    toon()
    expect(host.querySelector('h2')!.textContent).toBe(t('presentatie.overzicht'))
    const tegels = [...host.querySelectorAll('.pres-tegel')]
    expect(tegels).toHaveLength(lang.fasen.length)
    for (const tegel of tegels) expect(tegel.querySelector('svg[data-vorm]')).not.toBeNull()
    expect(status()).toBe(t('presentatie.stapOverzicht', { totaal: String(lang.fasen.length) }))
  })

  it('toont per fase één slide met al haar items, niet afgekapt', () => {
    toon()
    for (let i = 0; i < lang.fasen.length; i++) {
      toets('ArrowRight')
      const fase = lang.fasen[i]!
      expect(host.querySelector('h2')!.textContent).toContain(`${i + 1} · `)
      const aantal = fase.signalen.length + fase.doen.length + fase.nietDoen.length + fase.triggers.length
      expect(host.querySelectorAll('.pres-item')).toHaveLength(aantal)
      expect(aantal).toBeGreaterThan(0)
    }
  })

  it('kondigt bij elke wissel de fase aan in dezelfde live-regio', () => {
    toon(volledig)
    const regio = host.querySelector('[role="status"]')!
    const n = String(volledig.fasen.length)
    toets('ArrowRight')
    expect(status()).toBe(t('presentatie.stapFase', { nu: '1', totaal: n, naam: volledig.fasen[0]!.naam }))
    toets('ArrowRight')
    expect(status()).toBe(t('presentatie.stapFase', { nu: '2', totaal: n, naam: volledig.fasen[1]!.naam }))
    // Een live-regio werkt alleen als het element blijft staan: niet per slide opnieuw mounten.
    expect(host.querySelector('[role="status"]')).toBe(regio)
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(1)
  })

  it('toont op de fase-slide de rol en het "wanneer" van een contactpersoon, niet de naam of het nummer', () => {
    toon(volledig)
    const contact = volledig.contacten.find((c) => c.rol && c.wanneer && c.faseIds.some((id) => volledig.fasen.some((f) => f.id === id)))!
    expect(contact).toBeDefined()
    const index = volledig.fasen.findIndex((f) => contact.faseIds.includes(f.id))
    for (let i = 0; i <= index; i++) toets('ArrowRight')
    const rijen = [...host.querySelectorAll('.pres-contact')]
    const rij = rijen.find((r) => r.textContent!.includes(contact.rol))!
    expect(rij).toBeDefined()
    expect(rij.textContent).toContain(contact.wanneer)
    if (contact.naam) expect(rij.textContent).not.toContain(contact.naam)
    if (contact.telefoon) expect(rij.textContent).not.toContain(contact.telefoon)
  })

  it('maakt een lange slide scrollbaar met het toetsenbord', () => {
    toon(lang)
    toets('ArrowRight')
    const main = host.querySelector<HTMLElement>('main.pres-main')!
    expect(main.tabIndex).toBe(0)
    main.focus()
    expect(document.activeElement).toBe(main)
    const kaderCss = readFileSync(resolve(__dirname, '../../../../packages/ui/src/ui.css'), 'utf8')
    expect(kaderCss).toMatch(/\.pres-main \{[^}]*overflow-y: auto/)
    expect(kaderCss).toMatch(/\.pres-main \{[^}]*flex: 1/)
  })
})

describe('bediening', () => {
  it('werkt met knoppen en toetsen, en Esc sluit af', () => {
    const sluit = vi.fn()
    toon(volledig, sluit)
    klik(t('presentatie.volgende'))
    expect(status()).toContain(volledig.fasen[0]!.naam)
    klik(t('presentatie.vorige'))
    expect(host.querySelector('h2')!.textContent).toBe(t('presentatie.overzicht'))
    toets('End')
    expect(status()).toContain(volledig.fasen.at(-1)!.naam)
    toets('Home')
    expect(host.querySelector('h2')!.textContent).toBe(t('presentatie.overzicht'))
    toets('Escape')
    expect(sluit).toHaveBeenCalledTimes(1)
  })

  it('zet de focus in de presentatie en brengt hem bij sluiten terug', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    toon()
    expect(host.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true)
    act(() => root!.unmount())
    root = undefined
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('heeft focusbare knoppen met een naam (veeg is een aanvulling, geen vereiste)', () => {
    toon()
    for (const b of host.querySelectorAll('button')) expect((b.textContent || b.getAttribute('aria-label') || '').length).toBeGreaterThan(0)
    expect(host.querySelector('main')!.tabIndex).toBe(0)
  })
})

describe('privacy', () => {
  const metGegevens = volledig.contacten.filter((c) => c.naam || c.telefoon)

  it('toont standaard geen voornaam, naam of telefoonnummer, en geen tel-link', () => {
    expect(metGegevens.length).toBeGreaterThan(0)
    toon(volledig)
    const tekst: string[] = []
    for (let i = 0; i <= volledig.fasen.length; i++) {
      tekst.push(host.textContent ?? '')
      expect(host.querySelector('a[href^="tel:"]')).toBeNull()
      toets('ArrowRight')
    }
    const alles = tekst.join(' ')
    for (const c of metGegevens) {
      if (c.naam) expect(alles).not.toContain(c.naam)
      if (c.telefoon) expect(alles).not.toContain(c.telefoon)
    }
    // Items zijn inhoud van het plan en blijven staan; de voornaam in de kop is het gevoelige veld.
    expect(host.querySelector('.pres-kop')!.textContent).not.toContain(volledig.kop.voornaam)
  })

  it('toont naam en nummer pas na het aanzetten, en niet als link', () => {
    toon(volledig)
    const contact = metGegevens.find((c) => c.telefoon && c.faseIds.some((id) => volledig.fasen.some((f) => f.id === id)))!
    const index = volledig.fasen.findIndex((f) => contact.faseIds.includes(f.id))
    for (let i = 0; i <= index; i++) toets('ArrowRight')
    const vink = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    act(() => vink.click())
    expect(host.textContent).toContain(contact.telefoon!)
    expect(host.querySelector('.pres-kop')!.textContent).toContain(volledig.kop.voornaam)
    expect(host.querySelector('a[href^="tel:"]')).toBeNull()
  })

  it('schrijft niets naar opslag en gebruikt het netwerk niet', () => {
    const sets = [vi.spyOn(Storage.prototype, 'setItem'), vi.spyOn(Storage.prototype, 'removeItem'), vi.spyOn(Storage.prototype, 'clear')]
    const idb = { open: vi.fn(), databases: vi.fn(), deleteDatabase: vi.fn() }
    vi.stubGlobal('indexedDB', idb)
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const beacon = vi.fn()
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { sendBeacon: beacon }))
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const cookie = document.cookie
    toon()
    for (let i = 0; i <= lang.fasen.length; i++) toets('ArrowRight')
    klik(t('presentatie.groterLabel'))
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click())
    toets('Escape')
    for (const s of sets) expect(s).not.toHaveBeenCalled()
    expect(idb.open).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(beacon).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    expect(document.cookie).toBe(cookie)
    expect(localStorage.length + sessionStorage.length).toBe(0)
  })
})

describe('leesbaarheid (spec §6.3)', () => {
  it('maakt de tekst in de presentatie nergens kleiner dan het kader met px', () => {
    const css = appCss
    const regels = css.split('\n').filter((r) => /\.pres-/.test(r))
    expect(regels.length).toBeGreaterThan(0)
    for (const r of regels) expect(r).not.toMatch(/font-size:\s*[\d.]+(px|pt)/)
    const ui = uiCss
    for (const m of ui.matchAll(/\.presentatie(?:\.pres-size-\d)?\s*\{[^}]*font-size:\s*(\d+)px/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(22)
  })
})

describe('fasekleur en patroon (spec §6.5, §7.1)', () => {
  it('gebruikt geldige rand-declaraties en toont het patroon', () => {
    expect(appCss).toMatch(/\.pres-fase \{[^}]*border-left: 0\.35em var\(--fase-stijl, solid\) var\(--fase-kleur\)/)
    expect(appCss).not.toMatch(/border-left:[^;]*--fase-randstijl/)
    expect(appCss).toMatch(/\.pres-fase::before \{[^}]*var\(--fase-patroon/)
    expect(appCss).toMatch(/\.pres-tegel::before \{[^}]*var\(--fase-patroon/)
    for (const m of appCss.matchAll(/--fase-randstijl: \d+px (\w+);/g)) expect(appCss).toContain(`--fase-stijl: ${m[1]};`)
  })
})
