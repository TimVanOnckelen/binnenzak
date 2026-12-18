import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import type { LicenseClaims, LicenseStatus } from '@binnenzak/license'
import { GRATIS, LicenseContext, type AppLicense } from './license'
import { formatDate, t } from './i18n'
import App from './App'
import { serializePlan } from './format/signaleringsplan'
import { chromeWindow } from './test/fakeFiles'
import { M, metMarkeringen, testSession } from './test/markeerplan'
import { safariWindow } from './test/fakeFiles'
import { bouwDocx, downloadBlob } from './export/docx'

/*
 * #187, spec licentietoken §5.2 en §10.5 (A1 tot A5), in het Signaleringsplan: wat elke
 * licentiestate in de app mag. De licentie komt uit LicenseContext, zoals in de tests van
 * Gezinsplan: zolang aanmelden (#21) niet bestaat, zet niets in de app `organisatie`.
 */

vi.mock('./export/docx', async (orig) => {
  const echt = await orig<typeof import('./export/docx')>()
  return { ...echt, bouwDocx: vi.fn(async () => new Blob(['docx'])), downloadBlob: vi.fn() }
})

const DAY = 24 * 60 * 60
const T0 = 1_796_860_800
const claims: LicenseClaims = {
  sub: '00000000-0000-4000-8000-000000000001',
  tid: '00000000-0000-4000-8000-0000000000aa',
  apps: ['signaleringsplan'],
  tier: 'tot-25',
  deviceMode: 'personal',
  features: [],
  iat: T0,
  exp: T0 + 7 * DAY,
  graceUntil: T0 + 21 * DAY,
}
const org = (status: LicenseStatus): AppLicense => ({ kind: 'organisatie', status, updateNeeded: false, deviceMode: 'personal' })
const NIET_IN_LICENTIE = org({ state: 'readonly', claims: { ...claims, apps: ['gezinsplan'] }, reason: 'app-niet-in-licentie' })
const GRACE = org({ state: 'grace', claims })
const ACTIVE = org({ state: 'active', claims })

const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
let root: Root | undefined
let host: HTMLElement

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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(bouwDocx).mockClear()
  vi.mocked(downloadBlob).mockClear()
})

const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const click = async (text: string) => {
  const b = button(text)
  expect(b, text).toBeTruthy()
  await act(async () => b!.click())
}
const meldingen = () => document.querySelector('.notices')?.textContent ?? ''
const editor = () => host.querySelector('.plan-editor')!

/** Een gevuld planbestand, zoals de gebruiker het kiest bij Openen. */
function planBestand(): string {
  const ts = testSession(createFileConnector({ window: safariWindow().window }))
  ts.session.newPlan()
  ts.session.update(metMarkeringen(ts.session.snapshot().doc!.plan))
  const doc = ts.session.snapshot().doc!
  return serializePlan(doc.plan, doc.meta)
}

async function start(license: AppLicense) {
  const files = chromeWindow()
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <LicenseContext.Provider value={license}>
        <App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: files.window }) }} />
      </LicenseContext.Provider>,
    ),
  )
  await vi.waitFor(() => expect(button(t('app.openen'))).toBeTruthy())
  return files
}

async function openPlan(files: ReturnType<typeof chromeWindow>) {
  const text = planBestand()
  files.choose(text)
  await click(t('app.openen'))
  await vi.waitFor(() => expect(host.querySelector('#plan-titel')?.textContent).toBe(M.voornaam))
  return text
}

/** Velden en knoppen in de editor die iets aan het plan kunnen wijzigen. */
function bewerkbareVelden(): Element[] {
  return [...editor().querySelectorAll('input, textarea, select, button, [contenteditable="true"]')].filter(
    // `:disabled` telt ook een veld in een uitgeschakelde fieldset (de fasen van een contactpersoon).
    // De knop om een fase in of uit te klappen wijzigt niets aan het plan.
    (el) => !el.matches(':disabled') && !(el as HTMLInputElement).readOnly && !el.matches('.fase-toggle'),
  )
}

describe('readonly (app-niet-in-licentie): openen en exporteren werken, bewerken niet (A1, A2)', () => {
  it('startscherm: openen kan, een nieuw plan of het voorbeeld niet', async () => {
    await start(NIET_IN_LICENTIE)
    const nieuw = [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === t('app.nieuwPlan'))
    expect(nieuw.length).toBeGreaterThan(0)
    for (const b of nieuw) expect(b.disabled).toBe(true)
    expect(button(t('start.voorbeeld'))?.disabled).toBe(true)
    expect(button(t('app.openen'))?.disabled).toBe(false)
  })

  it('A1: een plan openen werkt, met het alleen-lezenpaneel en de melding', async () => {
    const files = await start(NIET_IN_LICENTIE)
    await openPlan(files)
    const paneel = host.querySelector('[role="region"][aria-labelledby="licentie-alleen-lezen-titel"]')
    expect(paneel?.textContent).toContain(t('licentie.nietInLicentie'))
    expect(meldingen()).toContain(t('licentie.nietInLicentie'))
    // Niet de tekst voor een bestand uit een nieuwere versie: dat is een andere vlag (spec §5.2).
    expect(meldingen()).not.toContain(t('app.alleenLezen'))
  })

  it('A2: geen bewerkbare velden, geen nieuw plan, geen ongedaan maken en geen nieuwe opmerking', async () => {
    const files = await start(NIET_IN_LICENTIE)
    await openPlan(files)
    expect(bewerkbareVelden()).toEqual([])
    expect(button(t('app.nieuwPlan'))).toBeUndefined()
    expect(button(t('app.ongedaanMaken'))).toBeUndefined()
    expect(button(t('app.opnieuw'))).toBeUndefined()
    await click(t('app.opmerkingen'))
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('A1: "Bewaren als bestand" blijft (B-15) en schrijft het plan ongewijzigd weg', async () => {
    const files = await start(NIET_IN_LICENTIE)
    const text = await openPlan(files)
    expect(button(t('app.bewarenVersleuteld'))).toBeTruthy()
    await click(t('app.bewarenAlsBestand'))
    await vi.waitFor(() => expect(meldingen()).toContain(t('app.bewaard')))
    expect(JSON.parse(files.text())).toEqual(JSON.parse(text))
  })

  it('A1: afdrukken, PDF en Word blijven werken', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const files = await start(NIET_IN_LICENTIE)
    await openPlan(files)

    await click(t('app.afdrukken'))
    await click(t('afdruk.afdrukken'))
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    await click(t('docx.knop'))
    await vi.waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1))
    expect(bouwDocx).toHaveBeenCalledTimes(1)
    // De knop van het paneel, niet "Sluiten" van het plan (zelfde tekst).
    const sluitPaneel = [...document.querySelectorAll('.afdruk-paneel button')].find((b) => b.textContent === t('afdruk.sluiten')) as HTMLButtonElement
    await act(async () => sluitPaneel.click())

    const blobs: Blob[] = []
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:test'))
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await click(t('app.pdf'))
    await click(t('pdf.maken'))
    expect(blobs.map((b) => b.type)).toEqual(['application/pdf'])
  })

  it('de diagnose noemt de state en de reden, met vaste termen', async () => {
    let rapport = ''
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => void (rapport = s) }, configurable: true })
    const files = await start(NIET_IN_LICENTIE)
    await openPlan(files)
    await click(t('app.diagnoseKopieren'))
    await vi.waitFor(() => expect(rapport).toContain('Licentie: organisatie, readonly (app-niet-in-licentie)'))
    expect(rapport).not.toContain(claims.tid)
    expect(rapport).not.toContain(claims.sub)
    delete (navigator as { clipboard?: unknown }).clipboard
  })
})

describe('grace, active en gratis', () => {
  it('A3: grace: bewerken werkt en er is een waarschuwing met de datum', async () => {
    const files = await start(GRACE)
    expect(meldingen()).toContain(t('licentie.gratie', { datum: formatDate(claims.graceUntil * 1000) }))
    await openPlan(files)
    expect(bewerkbareVelden().length).toBeGreaterThan(0)
    expect(button(t('app.nieuwPlan'))).toBeTruthy()
    expect(host.querySelector('[aria-labelledby="licentie-alleen-lezen-titel"]')).toBeNull()
  })

  it('active: bewerken werkt, geen licentiemelding', async () => {
    const files = await start(ACTIVE)
    await openPlan(files)
    expect(bewerkbareVelden().length).toBeGreaterThan(0)
    expect(document.querySelector('[data-notice-id="licentie"]')).toBeNull()
    expect(meldingen()).not.toContain(t('licentie.gratie', { datum: formatDate(claims.graceUntil * 1000) }))
  })

  it('A5: gratis (B-10): geen licentiemelding, alles werkt zoals nu', async () => {
    const files = await start(GRATIS)
    for (const key of ['licentie.gratie', 'licentie.alleenLezen', 'licentie.nietInLicentie', 'licentie.herladen'] as const) {
      expect(meldingen()).not.toContain(t(key, { datum: '' }).slice(0, 20))
    }
    expect(button(t('app.nieuwPlan'))?.disabled).toBe(false)
    await openPlan(files)
    expect(bewerkbareVelden().length).toBeGreaterThan(0)
  })
})

describe('toegankelijkheid van de licentiemelding (A4)', () => {
  it('de melding staat in de live-regio, is met het toetsenbord te sluiten en blijft dicht; axe zonder fouten', async () => {
    const files = await start(NIET_IN_LICENTIE)
    await openPlan(files)
    const melding = [...document.querySelectorAll('.notices .notice')].find((n) => n.textContent?.includes(t('licentie.nietInLicentie')))
    expect(melding).toBeTruthy()
    const sluit = melding!.querySelector('button')!
    expect(sluit.getAttribute('type')).toBe('button')
    expect(sluit.tabIndex).toBe(0)
    sluit.focus()
    expect(document.activeElement).toBe(sluit)
    // Enter of spatie op een echte knop is een klik.
    await act(async () => sluit.click())
    expect(meldingen()).not.toContain(t('licentie.nietInLicentie'))
    // Een volgende render toont ze niet opnieuw.
    await click(t('app.opmerkingen'))
    expect(meldingen()).not.toContain(t('licentie.nietInLicentie'))
    const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  })
})

describe('toestelmodus uit de token (ADR-0007, spec §9)', () => {
  it('een token met deviceMode shared in een personal build haalt het plan meteen weg en wist de opslag', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.setItem('signaleringsplan_backup_since', '1')
    const shared: AppLicense = { kind: 'organisatie', status: { state: 'active', claims: { ...claims, deviceMode: 'shared' } }, updateNeeded: false, deviceMode: 'shared' }
    root = createRoot(host)
    await act(async () =>
      root!.render(
        <LicenseContext.Provider value={shared}>
          <App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }) }} />
        </LicenseContext.Provider>,
      ),
    )
    await vi.waitFor(() => expect(host.textContent).toContain(t('app.escalatie')))
    expect(host.querySelector('#plan-titel')).toBeNull()
    await vi.waitFor(() => expect(localStorage.length).toBe(0))
    expect(sessionStorage.getItem('binnenzak_device_shared')).not.toBeNull()
    sessionStorage.clear()
  })

  it('gratis en een token met personal: geen escalatie', async () => {
    await start(ACTIVE)
    expect(host.textContent).not.toContain(t('app.escalatie'))
  })
})

describe('tijdens de start van de licentie', () => {
  it('tijdens de start: nog niet bewerken, maar geen paneel en geen melding (geen opflitsen)', async () => {
    const starting: AppLicense = { kind: 'organisatie', status: { state: 'readonly', claims: null, reason: 'geen-token' }, updateNeeded: false, starting: true }
    const files = await start(starting)
    await openPlan(files)
    expect(bewerkbareVelden()).toEqual([])
    expect(host.querySelector('[aria-labelledby="licentie-alleen-lezen-titel"]')).toBeNull()
    expect(document.querySelector('[data-notice-id="licentie"]')).toBeNull()
  })
})
