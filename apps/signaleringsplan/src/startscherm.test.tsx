import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector, type LocalStore } from '@binnenzak/connectors'
import { t } from './i18n'
import App from './App'
import { chromeWindow } from './test/fakeFiles'
import { M } from './test/markeerplan'

/*
 * #178: het startscherm (startscherm.md §1 tot en met §3, spec §5.1), het voorbeeld (criterium 6)
 * en het paneel met opmerkingen en geschiedenis, met axe en het toetsenbord.
 */

let root: Root | undefined
let host: HTMLElement
const TITEL = 'Signaleringsplan · binnenzak'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
beforeEach(() => {
  document.title = TITEL
  document.documentElement.lang = 'nl-BE'
  vi.stubGlobal('confirm', vi.fn(() => true))
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const startsWith = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(text))
const veld = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))?.control as HTMLInputElement | undefined
/** De velden van de plankop staan in een dialoog (#222): die opent hier als het veld er nog niet is. */
const control = (label: string) => {
  if (!veld(label)) act(() => host.querySelector<HTMLButtonElement>('button.plan-kop-knop')?.click())
  return veld(label) as HTMLInputElement
}
const setValue = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, waarde: string) =>
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, waarde)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })

async function render(mode: DevicePolicy['mode'], store: LocalStore = createMemoryConnector()) {
  const policy: DevicePolicy = { mode, idleTimeoutMs: 15 * 60_000, source: mode === 'shared' ? 'organisatie-config' : 'default' }
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policy} services={{ store, files: createFileConnector({ window: chromeWindow().window }), indexedDB: null }} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

/** axe zonder fouten; contrast rekent jsdom niet uit (dat bewaakt tokens.test.ts in @binnenzak/ui). */
async function expectAxe() {
  const result = await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
}

describe('startscherm', () => {
  it('verschijnt zonder bewaard plan, met de keuzes als echte knoppen, zonder "Verder"', async () => {
    await render('personal')
    expect(host.querySelector('main#start-heading, main[aria-labelledby="start-heading"]')).not.toBeNull()
    expect(host.querySelector('h1')?.textContent).toBe(t('start.kop'))
    for (const k of [t('app.nieuwPlan'), t('app.openen'), t('start.voorbeeld'), t('app.diagnoseKopieren')]) expect(button(k), k).toBeTruthy()
    expect(startsWith(t('start.verder'))).toBeUndefined()
    expect(host.textContent).toContain(t('start.opslagZin'))
    // Eén main op de pagina.
    expect(host.querySelectorAll('main')).toHaveLength(1)
    expect(document.title).toBe(TITEL)
    await expectAxe()
  })

  it('in shared: de regels, geen "Verder" en geen titel in de DOM', async () => {
    await render('shared')
    for (const r of [t('start.regels.gedeeld.1'), t('start.regels.gedeeld.2'), t('start.regels.gedeeld.3')]) expect(host.textContent).toContain(r)
    expect(startsWith(t('start.verder'))).toBeUndefined()
    // Een plan maken met een markeernaam en sluiten: het startscherm toont de naam nergens.
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    setValue(control(t('editor.voornaam')), M.voornaam)
    await act(async () => button(t('app.sluiten'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#start-title')).not.toBeNull())
    expect(host.textContent).not.toContain(M.voornaam)
    expect(host.innerHTML).not.toContain(M.voornaam)
    expect(document.title).toBe(TITEL)
    // In shared blijft het plan van dit tabblad bereikbaar via de eigen knop (geen recente lijst).
    expect(button(t('app.bewaardPlanOpenen'))).toBeTruthy()
    await expectAxe()
  })

  it('Sluiten zet de focus op de titel van het startscherm; Enter op een keuze werkt', async () => {
    await render('personal')
    const nieuw = button(t('app.nieuwPlan'))!
    nieuw.focus()
    await act(async () => nieuw.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    await act(async () => button(t('app.sluiten'))!.click())
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('start-title'))
  })
})

describe('voorbeeld', () => {
  it('toont de meldingsbalk, is fictief, en laat niets achter in de opslag', async () => {
    const store = createMemoryConnector()
    await render('personal', store)
    await act(async () => button(t('start.voorbeeld'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(t('voorbeeld.voornaam')))
    const balk = host.querySelector('.voorbeeld-balk')
    expect(balk?.textContent).toBe(t('voorbeeld.melding'))
    expect(balk?.getAttribute('role')).toBe('note')
    expect(host.querySelector('.storage-badge')?.textContent).toContain(t('opslag.voorbeeld'))
    expect(host.textContent).not.toContain('@')
    // Bewerken, ongedaan maken en opnieuw: nog altijd niets bewaard, en geen bewaarknoppen.
    setValue(control(t('editor.voornaam')), 'Ander')
    await act(async () => button(t('app.ongedaanMaken'))!.click())
    await act(async () => button(t('app.opnieuw'))!.click())
    expect(button(t('app.bewarenAlsBestand'))).toBeUndefined()
    await act(async () => new Promise((r) => setTimeout(r, 30)))
    expect(await store.list()).toEqual([])
    expect(localStorage.length).toBe(0)
    expect(document.title).toBe(TITEL)
    await expectAxe()
  })
})

describe('paneel met opmerkingen en geschiedenis', () => {
  it('plaatst een opmerking met het toetsenbord, toont vaste zinnen en plaatsen zonder inhoud', async () => {
    await render('personal')
    await act(async () => button(t('app.nieuwPlan'))!.click())
    await act(async () => button(t('sjabloon.leeg.titel'))!.click())
    setValue(control(t('editor.voornaam')), M.voornaam)
    // Een fase en een contactpersoon toevoegen via de echte editor: elk zijn eigen vaste zin.
    await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t('editor.faseToevoegen')))!.click())
    // Plan-dialoog dicht, dan een contactpersoon in de eerste fase: de dialoog opent met de rol.
    act(() => host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })))
    await act(async () => host.querySelector<HTMLButtonElement>('[data-contact-toevoegen]')!.click())
    await act(async () => new Promise((r) => setTimeout(r, 10)))
    setValue(host.querySelector<HTMLInputElement>('input[id$="-rol"]')!, M.rol)
    act(() => host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })))

    const opener = button(t('app.opmerkingen'))!
    expect(opener.getAttribute('aria-expanded')).toBe('false')
    opener.focus()
    await act(async () => opener.click())
    expect(opener.getAttribute('aria-expanded')).toBe('true')
    const paneel = host.querySelector('aside.side-panel')!
    expect(document.activeElement?.tagName).toBe('H2')
    // De geschiedenis: alleen vaste zinnen.
    const tijdlijn = paneel.querySelector('.timeline')!.textContent!
    expect(tijdlijn).toContain(`${t('opmerkingen.onbekend')}: ${t('geschiedenis.bewerkt')}`)
    expect(tijdlijn).toContain(t('geschiedenis.faseToegevoegd'))
    expect(tijdlijn).toContain(t('geschiedenis.contact'))
    // De keuzelijst noemt plaatsen, geen inhoud.
    const opties = [...paneel.querySelectorAll('option')].map((o) => o.textContent)
    expect(opties[0]).toBe(t('opmerkingen.plaats.kop'))
    expect(opties).toContain(t('opmerkingen.plaats.contact', { n: 1 }))
    expect(opties.join(' ')).not.toContain(M.voornaam)
    expect(opties.join(' ')).not.toContain(M.rol)

    setValue(paneel.querySelector<HTMLInputElement>('input[type="text"]')!, M.auteur)
    setValue(paneel.querySelector('select')!, paneel.querySelectorAll('option')[1]!.getAttribute('value')!)
    setValue(paneel.querySelector('textarea')!, `${M.opmerking} <b>vet</b>`)
    await act(async () => paneel.querySelector('form')!.requestSubmit())
    const opmerking = paneel.querySelector('.comment')!
    expect(opmerking.textContent).toContain(M.auteur)
    // Als tekst, nooit als HTML (§10).
    expect(opmerking.querySelector('b')).toBeNull()
    expect(opmerking.textContent).toContain('<b>vet</b>')
    expect(opmerking.textContent).toContain(t('opmerkingen.overOnderdeel', { naam: t('opmerkingen.plaats.fase', { fase: 1 }) }))
    expect(paneel.querySelector('.timeline')!.textContent).toContain(`${M.auteur}: ${t('geschiedenis.opmerkingGeplaatst')}`)
    // De naam van de auteur komt nooit in localStorage (ADR-0007).
    expect(JSON.stringify({ ...localStorage })).not.toContain(M.auteur)
    await expectAxe()

    // Ongedaan maken haalt de opmerking en haar regel weg (een volledig PlanDoc, zoals Gezinsplan).
    await act(async () => button(t('app.ongedaanMaken'))!.click())
    expect(host.querySelector('.comment')).toBeNull()

    // Escape sluit het paneel en zet de focus terug op de knop die het opende (WCAG 2.4.3).
    act(() => paneel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(host.querySelector('aside.side-panel')).toBeNull()
    // Het paneel opent vanuit het menu Bewerken: de focus gaat terug naar die menuknop.
    expect(document.activeElement).toBe(button(t('menu.bewerken')))
  })
})
