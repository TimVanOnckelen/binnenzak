import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { expectNothingStored, watchIndexedDb } from '../../../packages/core/src/testkit'
import { fixture } from '../../../packages/core/src/testkit'
import { t } from './i18n'
import type { AppServices } from './App'
import { chromeWindow } from './test/fakeFiles'

/*
 * #177: de app in de modus `shared` (ADR-0007, versleuteling.md §7 punt 12) en de toegankelijke
 * basis. Zonder geïnjecteerde opslag, dus met de echte samenstelling uit storage.ts.
 */

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  // De sleutelring is een singleton per tabblad: elke test is een nieuw tabblad.
  vi.resetModules()
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

async function render(mode: DevicePolicy['mode'], services?: AppServices) {
  const { default: App } = await import('./App')
  const policy: DevicePolicy = { mode, idleTimeoutMs: 15 * 60_000, source: mode === 'shared' ? 'organisatie-config' : 'default' }
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policy} services={services} />))
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

describe('gedeeld toestel', () => {
  it('een plan maken en sluiten opent geen IndexedDB, maakt geen sleutelring en schrijft niets in Web Storage', async () => {
    const watched = watchIndexedDb()
    await render('shared')
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    expect(host.textContent).toContain(t('opslag.tabblad'))
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    // Geen passkey-knop: zonder sleutelring is er niets te ontgrendelen.
    expect(button(t('app.passkey'))).toBeUndefined()
    await act(async () => button(t('app.sluiten'))!.click())
    await act(async () => new Promise((r) => setTimeout(r, 30)))
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('tegenproef in personal: de sleutelring opent wel IndexedDB (de test hierboven kan dus falen)', async () => {
    const watched = watchIndexedDb()
    await render('personal')
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(watched.opened.length).toBeGreaterThan(0))
    expect(button(t('app.passkey'))).toBeTruthy()
  })
})

describe('toegankelijke basis', () => {
  it('elke actie is een echte knop met een tekst, in een benoemde groep', async () => {
    watchIndexedDb()
    await render('shared')
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    // Het startscherm (#178) heeft twee benoemde groepen: de keuzes en de acties van de app.
    const groepen = [...host.querySelectorAll('[role="group"]')].map((g) => g.getAttribute('aria-label'))
    expect(groepen).toContain(t('app.acties'))
    expect(groepen).toContain(t('start.keuzes'))
    for (const b of host.querySelectorAll('button')) {
      expect(b.getAttribute('type')).toBe('button')
      expect(b.textContent?.trim()).not.toBe('')
    }
    expect(host.querySelector('h1')).not.toBeNull()
  })

})

/*
 * WCAG 2.4.3 en 3.2.2: een knop die na zijn eigen klik verdwijnt, mag de focus niet op <body>
 * laten vallen. De gebruiker moet weten wat er gebeurd is zonder opnieuw van boven te tabben.
 */
describe('focus na een knop die verdwijnt', () => {
  const notices = () => document.querySelector('.notices')?.textContent ?? ''
  // Na vi.resetModules dynamisch laden: anders komen de foutklassen uit een andere module-instantie
  // dan die van App, en herkent errorCodeOf ze niet.
  const connectors = () => import('@binnenzak/connectors')

  it('Sluiten: de focus gaat naar de titel van het startscherm en er komt een melding', async () => {
    watchIndexedDb()
    await render('shared')
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    const sluiten = button(t('app.sluiten'))!
    sluiten.focus()
    await act(async () => sluiten.click())
    // Sinds #178 vervangt het startscherm de lege toestand.
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('start-title'))
    expect(document.activeElement?.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement?.textContent).toBe(t('start.titel'))
    expect(notices()).toContain(t('app.gesloten'))
    // De melding zit in een live-regio, zodat een schermlezer ze voorleest (WCAG 4.1.3).
    expect(document.querySelector('[role="status"]')?.textContent).toContain(t('app.gesloten'))
  })

  it('Plan van dit toestel openen: de focus gaat naar de kop van het plan, de melding "gesloten" verdwijnt', async () => {
    const { createFileConnector, createMemoryConnector } = await connectors()
    await render('personal', { store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }) })
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('.storage-badge')?.textContent).toContain(t('opslag.bewaard')))
    await act(async () => button(t('app.sluiten'))!.click())
    await vi.waitFor(() => expect(button(t('app.bewaardPlanOpenen'))).toBeTruthy())
    const openen = button(t('app.bewaardPlanOpenen'))!
    openen.focus()
    await act(async () => openen.click())
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('plan-titel'))
    expect(notices()).not.toContain(t('app.gesloten'))
  })

  it('Bewaar als nieuw bestand: de foutmelding verdwijnt na succes en de focus valt niet op <body>', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true))
    const { createFileConnector, createMemoryConnector } = await connectors()
    const fake = chromeWindow()
    await render('personal', { store: createMemoryConnector(), files: createFileConnector({ window: fake.window }) })
    await vi.waitFor(() => expect(button(t('app.openen'))).toBeTruthy())
    fake.choose(fixture('signaleringsplan/geldig/volledig.binnenzak').text)
    await act(async () => button(t('app.openen'))!.click())
    await vi.waitFor(() => expect(button(t('app.bewarenAlsBestand'))).toBeTruthy())
    fake.gone()
    await act(async () => button(t('app.bewarenAlsBestand'))!.click())
    const alsNieuw = () => [...document.querySelectorAll('.notices button')].find((b) => b.textContent?.trim() === t('bestand.bewaarAlsNieuw')) as HTMLButtonElement | undefined
    await vi.waitFor(() => expect(alsNieuw()).toBeTruthy())
    // De bestandskiezer geeft een nieuw, bestaand bestand terug.
    fake.choose('')
    alsNieuw()!.focus()
    await act(async () => alsNieuw()!.click())
    await vi.waitFor(() => expect(notices()).toContain(t('app.bewaard')))
    expect(alsNieuw()).toBeUndefined()
    expect(notices()).not.toContain(t('bestand.weg'))
    expect(document.activeElement).not.toBe(document.body)
  })
})
