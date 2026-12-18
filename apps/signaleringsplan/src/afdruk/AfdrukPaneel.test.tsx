import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { fixture } from '../../../../packages/core/src/testkit'
import { openText } from '../format/signaleringsplan'
import { t } from '../i18n'
import { AfdrukPaneel } from './AfdrukPaneel'

/* #182: de papierinstelling wordt nergens bewaard (ADR-0007), de bevestiging bij een versleutelde herkomst
   (spec §5.4) en de melding bij overloop (spec §6.3). */

let root: Root | undefined
let host: HTMLElement
const plan = openText(fixture('signaleringsplan/geldig/volledig.binnenzak').text).plan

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
  delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
})

function toon(opts: { versleuteld?: boolean; melding?: (t: string) => void } = {}) {
  root = createRoot(host)
  act(() => root!.render(<AfdrukPaneel plan={plan} versleuteldeHerkomst={opts.versleuteld ?? false} melding={opts.melding ?? (() => {})} onSluiten={() => {}} />))
}
const klik = (el: Element) => act(() => (el as HTMLElement).click())
const knop = (tekst: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === tekst)!
const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.includes(label))!.querySelector('input')!

describe('papierinstelling in de modus shared (ADR-0007)', () => {
  it('schrijft bij kiezen en afdrukken niets naar localStorage, sessionStorage, IndexedDB of cookies', () => {
    const sets = [vi.spyOn(Storage.prototype, 'setItem'), vi.spyOn(Storage.prototype, 'removeItem'), vi.spyOn(Storage.prototype, 'clear')]
    const idb = { open: vi.fn(), databases: vi.fn() }
    vi.stubGlobal('indexedDB', idb)
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const cookie = document.cookie
    toon()
    klik(veld(t('afdruk.papier.a3')))
    klik(veld(t('afdruk.richting.staand')))
    klik(veld(t('afdruk.groter')))
    klik(knop(t('afdruk.afdrukken')))
    expect(print).toHaveBeenCalledTimes(1)
    for (const s of sets) expect(s).not.toHaveBeenCalled()
    expect(idb.open).not.toHaveBeenCalled()
    expect(idb.databases).not.toHaveBeenCalled()
    expect(document.cookie).toBe(cookie)
    expect(localStorage.length + sessionStorage.length).toBe(0)
  })

  it('heeft de vinkjes uit en onthoudt ze niet: een nieuw venster begint weer standaard', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    toon()
    for (const l of ['afdruk.achternaam', 'afdruk.contactgegevens'] as const) expect(veld(t(l)).checked).toBe(false)
    klik(veld(t('afdruk.achternaam')))
    expect(veld(t('afdruk.achternaam')).checked).toBe(true)
    act(() => root!.unmount())
    toon()
    expect(veld(t('afdruk.achternaam')).checked).toBe(false)
  })
})

describe('afdrukken van een plan uit een versleuteld bestand (spec §5.4)', () => {
  it('drukt niet af als de bevestiging geweigerd wordt', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    toon({ versleuteld: true })
    klik(knop(t('afdruk.afdrukken')))
    expect(confirm).toHaveBeenCalledWith(t('versleuteling.passphraseSavePlainConfirm'))
    expect(print).not.toHaveBeenCalled()
    expect(document.querySelector('.afdruk-wortel')).toBeNull()
  })
  it('drukt af na bevestiging', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    toon({ versleuteld: true })
    klik(knop(t('afdruk.afdrukken')))
    expect(print).toHaveBeenCalledTimes(1)
  })
  it('vraagt geen bevestiging bij een gewoon plan', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const confirm = vi.spyOn(window, 'confirm')
    toon()
    klik(knop(t('afdruk.afdrukken')))
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('als het bord ook bij het minimum niet past (spec §6.3)', () => {
  it('meldt het en gaat naar de leesversie in plaats van verder te verkleinen', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 5000 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 100 })
    const melding = vi.fn()
    toon({ melding })
    klik(knop(t('afdruk.afdrukken')))
    expect(melding).toHaveBeenCalledWith(t('afdruk.pastNiet'))
    expect(document.querySelector('.afdruk-wortel')?.getAttribute('data-modus')).toBe('leesversie')
  })
  it('geeft geen melding en blijft bij het bord als het past', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const melding = vi.fn()
    toon({ melding })
    klik(knop(t('afdruk.afdrukken')))
    expect(melding).not.toHaveBeenCalled()
    expect(document.querySelector('.afdruk-wortel')?.getAttribute('data-modus')).toBe('bord')
  })
})
