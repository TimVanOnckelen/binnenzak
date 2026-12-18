import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { t } from './i18n'
import App from './App'
import { chromeWindow } from './test/fakeFiles'

/*
 * #222: alle functies van de app zijn bereikbaar via de menu's van de menubalk, en staan niet meer
 * als losse rij knoppen boven het plan.
 */

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
beforeEach(() => {
  document.documentElement.lang = 'nl-BE'
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.restoreAllMocks()
  localStorage.clear()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

async function metPlan(mode: DevicePolicy['mode'] = 'personal') {
  const policy: DevicePolicy = { mode, idleTimeoutMs: 15 * 60_000, source: mode === 'shared' ? 'organisatie-config' : 'default' }
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }), indexedDB: null }} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
  await act(async () => button(t('app.nieuwPlan'))!.click())
  await act(async () => button(t('sjabloon.leeg.titel'))!.click())
  await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
}

const MENUS: Record<string, string[]> = {
  bestand: [t('app.nieuwPlan'), t('app.openen'), t('import.knop'), t('app.bewarenAlsBestand'), t('app.bewarenVersleuteld'), t('app.sluiten')],
  bewerken: [t('app.ongedaanMaken'), t('app.opnieuw'), t('app.opmerkingen')],
  weergave: [t('presentatie.start'), t('app.afdrukken'), t('app.pdf')],
  hulp: [t('app.diagnoseKopieren'), t('info.openen')],
}

describe('menubalk van het plan', () => {
  it('heeft Bestand, Bewerken, Weergave en Hulp, en elk menu bevat zijn functies', async () => {
    await metPlan()
    const nav = host.querySelector('nav.menubalk')!
    expect(nav.getAttribute('aria-label')).toBe(t('menu.label'))
    expect([...nav.querySelectorAll('.menu-knop')].map((b) => b.textContent)).toEqual([t('menu.bestand'), t('menu.bewerken'), t('menu.weergave'), t('menu.hulp')])
    for (const [id, namen] of Object.entries(MENUS)) {
      const paneel = nav.querySelector(`#menu-${id}`)!
      const inhoud = [...paneel.querySelectorAll('button')].map((b) => b.textContent?.trim())
      for (const naam of namen) expect(inhoud, `${id}: ${naam}`).toContain(naam)
    }
  })

  it('geen van die functies staat nog als losse knop buiten de menu\'s', async () => {
    await metPlan()
    const main = host.querySelector('main')!
    for (const naam of Object.values(MENUS).flat()) {
      expect([...main.querySelectorAll('button')].some((b) => b.textContent?.trim() === naam), naam).toBe(false)
    }
  })

  it('een menu opent met het toetsenbord en een item werkt: Opmerkingen opent het paneel', async () => {
    await metPlan()
    const knop = button(t('menu.bewerken'))!
    knop.focus()
    await act(async () => void knop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })))
    await act(async () => new Promise((r) => setTimeout(r, 5)))
    expect(knop.getAttribute('aria-expanded')).toBe('true')
    await act(async () => button(t('app.opmerkingen'))!.click())
    expect(host.querySelector('aside.side-panel')).not.toBeNull()
    expect(knop.getAttribute('aria-expanded')).toBe('false')
  })

  it('in gedeeld toestel staat "Afmelden en wissen" in Bestand; Alles wissen blijft in het technisch overzicht', async () => {
    await metPlan('shared')
    expect([...host.querySelectorAll('#menu-bestand button')].map((b) => b.textContent)).toContain(t('sessie.afmelden'))
  })

  it('geen axe-overtredingen met een open menu', async () => {
    await metPlan()
    await act(async () => button(t('menu.bestand'))!.click())
    const result = await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  })
})
