import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { t } from '../i18n'
import App from '../App'
import { chromeWindow } from '../test/fakeFiles'
import { maakZip, metKoppen, versleuteldDocx } from './fixtures.testkit'

/*
 * #193: de import uit Word in de app: kiezen, voorstel naast de originele tekst, bevestigen of
 * annuleren, met axe en het toetsenbord. Alleen fictieve documenten (fixtures.testkit.ts).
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

async function render() {
  const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
  root = createRoot(host)
  await act(async () =>
    root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }), indexedDB: null }} />),
  )
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

async function kies(bytes: Uint8Array, naam = 'geheim-bestand-van-voorbeeld.docx') {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = new File([bytes as BlobPart], naam)
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function expectAxe() {
  const result = await axe.run(host, { rules: { 'color-contrast': { enabled: false } } })
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
}

describe('import uit Word', { timeout: 20_000 }, () => {
  it('toont het voorstel naast de originele tekst, bruikbaar met toetsenbord en schermlezer', async () => {
    await render()
    await kies(await metKoppen())
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull(), { timeout: 10_000 })
    const dialog = host.querySelector('dialog')!
    // De naam en uitleg voor een schermlezer, en de focus op de titel.
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(t('import.titel'))
    // Wachten: de focus volgt in een effect na de render waarin de dialoog verschijnt; onder last
    // (de volledige suite in parallel) kwam deze controle soms te vroeg (wankel, ook op main).
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe(t('import.titel')))
    // Beide kolommen hebben een naam en zijn met Tab te bereiken, in leesvolgorde, vóór de knoppen.
    const kolommen = [...dialog.querySelectorAll<HTMLElement>('div.import-kolom')]
    expect(kolommen).toHaveLength(2)
    for (const k of kolommen) {
      expect(k.tabIndex).toBe(0)
      expect(document.getElementById(k.getAttribute('aria-labelledby')!)?.textContent).toBeTruthy()
    }
    expect(kolommen[0].textContent).toContain('Zingt zacht tijdens het spelen')
    expect(kolommen[1].textContent).toContain('Zingt zacht tijdens het spelen')
    expect(kolommen[1].textContent).toContain('Tekst zonder plaats in het plan.')
    const tabvolgorde = [...dialog.querySelectorAll<HTMLElement>('.import-kolom, input, button')].filter((e) => e.tabIndex >= 0)
    expect(tabvolgorde.map((e) => e.tagName)).toEqual(['DIV', 'DIV', 'INPUT', 'BUTTON', 'BUTTON'])
    // De bestandsnaam staat nergens op het scherm.
    expect(host.textContent).not.toContain('geheim-bestand')
    await expectAxe()
  })

  it('bevestigen maakt een nieuw plan, ook met de niet-ingedeelde tekst als aparte fase', async () => {
    await render()
    await kies(await metKoppen())
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull(), { timeout: 10_000 })
    await act(async () => button(t('import.overnemen'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    expect(host.querySelector('dialog')).toBeNull()
    const namen = [...host.querySelectorAll('.fase-kop h2')].map((h) => h.textContent ?? '')
    for (const naam of ['Groen', 'Oranje', 'Rood', t('import.nietIngedeeldNaam')]) expect(namen.some((n) => n.endsWith(naam))).toBe(true)
    expect(document.activeElement?.id).toBe('plan-titel')
  })

  it('zonder de niet-ingedeelde tekst mee te nemen: een bewuste keuze', async () => {
    await render()
    await kies(await metKoppen())
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull(), { timeout: 10_000 })
    await act(async () => host.querySelector<HTMLInputElement>('dialog input[type="checkbox"]')!.click())
    await act(async () => button(t('import.overnemen'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    expect([...host.querySelectorAll('.fase-kop h2')].some((h) => h.textContent?.endsWith(t('import.nietIngedeeldNaam')))).toBe(false)
  })

  it('annuleren (knop of Escape) maakt geen plan en zet de focus terug op de knop', async () => {
    await render()
    await kies(await metKoppen())
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull(), { timeout: 10_000 })
    await act(async () => host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })))
    await vi.waitFor(() => expect(host.querySelector('dialog')).toBeNull())
    // De importknop staat in het (dichte) menu Bestand: de focus gaat naar de menuknop.
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe(t('menu.bestand')))
    expect(host.querySelector('#plan-titel')).toBeNull()
    await kies(await metKoppen())
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull(), { timeout: 10_000 })
    await act(async () => button(t('import.annuleren'))!.click())
    expect(host.querySelector('dialog')).toBeNull()
    expect(host.querySelector('#plan-titel')).toBeNull()
  })

  it('een tekst zonder fasen kan niet overgenomen worden zonder de tekst mee te nemen', async () => {
    await render()
    const { zonderStructuur } = await import('./fixtures.testkit')
    await kies(await zonderStructuur())
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull(), { timeout: 10_000 })
    const live = host.querySelector<HTMLElement>('dialog [role="status"].import-melding')!
    expect(live.hidden).toBe(false)
    expect(host.querySelector('dialog .import-melding')?.textContent).toBe(t('import.geenFasen'))
    await act(async () => host.querySelector<HTMLInputElement>('dialog input[type="checkbox"]')!.click())
    expect(host.querySelector('dialog .import-melding')?.textContent).toBe(t('import.teWeinig'))
    // Dezelfde live region blijft in de DOM (niet vervangen, niet hidden), alleen de tekst wijzigt.
    expect(host.querySelector('dialog [role="status"].import-melding')).toBe(live)
    expect((live as HTMLElement).hidden).toBe(false)
    expect(host.querySelector('dialog button[aria-disabled="true"]')).not.toBeNull()
    const knop = button(t('import.overnemen'))!
    const melding = host.querySelector<HTMLElement>('dialog .import-melding')!
    expect(knop.getAttribute('aria-describedby')).toBe(melding.id)
    await act(async () => knop.click())
    expect(host.querySelector('dialog')).not.toBeNull()
    expect(document.activeElement).toBe(melding)
  })

  it.each([
    ['versleuteld', () => versleuteldDocx(), t('import.fout.versleuteld')],
    ['beschadigd', () => new TextEncoder().encode('geen zip'), t('import.fout.beschadigd')],
    ['beschadigd', () => maakZip({ 'a.txt': new Uint8Array(3) }), t('import.fout.beschadigd')],
  ])('een %s bestand geeft een nette melding, zonder inhoud of bestandsnaam', async (_naam, maak, tekst) => {
    await render()
    await kies(maak(), 'geheim-bestand-van-voorbeeld.docx')
    await vi.waitFor(() => expect(host.textContent).toContain(tekst), { timeout: 10_000 })
    expect(host.querySelector('dialog')).toBeNull()
    expect(host.textContent).not.toContain('geheim-bestand')
    await expectAxe()
  })
})
