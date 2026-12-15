import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  createLicenseCache,
  createLicenseSession,
  parseJwks,
  type LicenseClaims,
  type LicenseSession,
  type LicenseSnapshot,
  type LicenseStatus,
} from '@binnenzak/license'
import App from './App'
import {
  GRATIS,
  LicenseContext,
  REFRESH_INTERVAL_MS,
  isLicenseReadOnly,
  licenseDeviceMode,
  licenseNotice,
  licenseReadOnlyText,
  toAppLicense,
  useOrganisationLicense,
  type AppLicense,
} from './license'
import { examplePlan } from './model'
import { newDocumentMeta, serializePlan } from './format/gezinsplan'
import { formatDate, t } from './i18n'
import { fixture } from '../../../packages/core/src/testkit'
import { generateTestKey, jwksOf, memoryStorage, signTestToken, validClaims } from '../../../packages/license/src/testkit'

// #19, spec licentietoken §5.2, §7 en §10.5 (A1-A5): wat elke licentiestate in de app mag.

const { toSvg, toPng } = vi.hoisted(() => ({
  toSvg: vi.fn(async () => 'data:image/svg+xml;charset=utf-8,x'),
  toPng: vi.fn(async () => 'data:image/png;base64,x'),
}))
vi.mock('html-to-image', () => ({ toSvg, toPng }))

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

const DAY = 24 * 60 * 60
const T0 = 1_796_860_800 // 10/12/2026 00:00 UTC
const claims: LicenseClaims = {
  sub: '00000000-0000-4000-8000-000000000001',
  tid: '00000000-0000-4000-8000-0000000000aa',
  apps: ['gezinsplan'],
  tier: 'tot-25',
  deviceMode: 'personal',
  features: [],
  iat: T0,
  exp: T0 + 7 * DAY,
  graceUntil: T0 + 21 * DAY,
}
// De datum zoals de app ze toont (lokale tijdzone van de test).
const GRACE_DATE = formatDate((T0 + 21 * DAY) * 1000)
const org = (status: LicenseStatus, updateNeeded = false): AppLicense => ({ kind: 'organisatie', status, updateNeeded })
const ACTIVE = org({ state: 'active', claims })
const GRACE = org({ state: 'grace', claims })
const READONLY = org({ state: 'readonly', claims, reason: 'verlopen' })
const NO_TOKEN = org({ state: 'readonly', claims: null, reason: 'geen-token' })
const NOT_IN_LICENSE = org({ state: 'readonly', claims: { ...claims, apps: [] }, reason: 'app-niet-in-licentie' })

describe('licenseNotice', () => {
  it('A5: gratis en active: geen melding, bewerken mag', () => {
    expect(licenseNotice(GRATIS)).toBeNull()
    expect(licenseNotice(ACTIVE)).toBeNull()
    expect(isLicenseReadOnly(GRATIS)).toBe(false)
    expect(isLicenseReadOnly(ACTIVE)).toBe(false)
  })

  it('A3: grace: een waarschuwing met de datum, zonder uur, en bewerken mag', () => {
    const n = licenseNotice(GRACE)!
    expect(n).toMatchObject({ id: 'licentie', tone: 'warning' })
    expect(n.text).toContain(GRACE_DATE)
    expect(n.text).not.toMatch(/\d{2}:\d{2}/)
    expect(isLicenseReadOnly(GRACE)).toBe(false)
  })

  it('readonly: info, met een eigen tekst als de app niet in de licentie zit', () => {
    expect(licenseNotice(READONLY)).toEqual({ id: 'licentie', tone: 'info', text: t('licentie.alleenLezen') })
    expect(licenseNotice(NO_TOKEN)?.text).toBe(t('licentie.alleenLezen'))
    expect(licenseNotice(NOT_IN_LICENSE)?.text).toBe(t('licentie.nietInLicentie'))
    for (const l of [READONLY, NO_TOKEN, NOT_IN_LICENSE]) expect(isLicenseReadOnly(l)).toBe(true)
  })

  it('een nodige update gaat voor: herlaad de app', () => {
    expect(licenseNotice(org({ state: 'grace', claims }, true))).toEqual({ id: 'licentie', tone: 'info', text: t('licentie.herladen') })
  })

  it('tijdens de start: geen melding, nog niet bewerken', () => {
    const starting: AppLicense = { kind: 'organisatie', status: { state: 'readonly', claims: null, reason: 'geen-token' }, updateNeeded: false, starting: true }
    expect(licenseNotice(starting)).toBeNull()
    expect(isLicenseReadOnly(starting)).toBe(true)
  })

  it('geen tenant-ID, gebruikers-ID of tier in een melding', () => {
    for (const l of [GRACE, READONLY, NO_TOKEN, NOT_IN_LICENSE, org({ state: 'active', claims }, true)]) {
      const text = licenseNotice(l)!.text
      for (const secret of [claims.sub, claims.tid, claims.tier]) expect(text).not.toContain(secret)
    }
  })
})

// ---------------------------------------------------------------------------------------------
// De hele app in jsdom (A1, A2, A4, A5).

let root: Root | undefined
let host: HTMLElement | undefined
const saved: string[] = []

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  vi.stubGlobal('print', vi.fn())
  // Een plan uit een vorige test kan nog in IndexedDB staan; "vervangen?" altijd bevestigen.
  vi.stubGlobal('confirm', vi.fn(() => true))
  HTMLAnchorElement.prototype.click = () => {}
  saved.length = 0
  const fileText = serializePlan(examplePlan(), newDocumentMeta())
  const handle = (text: string) => ({
    kind: 'file',
    name: 'plan.binnenzak',
    getFile: async () => new File([text], 'plan.binnenzak', { type: 'application/json', lastModified: 1 }),
    createWritable: async () => ({
      write: async (b: Blob) => void saved.push(await b.text()),
      close: async () => {},
    }),
    queryPermission: async () => 'granted',
  })
  vi.stubGlobal('showOpenFilePicker', vi.fn(async () => [handle(fileText)]))
  vi.stubGlobal('showSaveFilePicker', vi.fn(async () => handle('')))
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
})

async function renderApp(license: AppLicense) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <LicenseContext.Provider value={license}>
        <App />
      </LicenseContext.Provider>,
    )
  })
  // Eerst de sleutelcontrole (KeyGate, #12): zolang die loopt, is er nog geen .editor-pane en
  // geen startscherm (#104). Daarna het een of het ander.
  await vi.waitFor(() => {
    expect(host!.querySelector('.editor-pane, .start')).not.toBeNull()
    expect(host!.querySelector('.loading')).toBeNull()
  })
  await act(async () => {})
  // Zonder bewaard plan opent het startscherm (#104). Deze tests willen het plan zelf: "Nieuw
  // plan", of "Plan openen" als de licentie alleen-lezen is en nieuw uit staat.
  if (host!.querySelector('.start')) {
    const nieuw = buttons().find((b) => b.textContent?.trim() === t('start.nieuw'))!
    const kies = nieuw.disabled ? buttons().find((b) => b.textContent?.trim() === t('start.openen'))! : nieuw
    await act(async () => kies.click())
    await vi.waitFor(() => expect(host!.querySelector('.start')).toBeNull())
    await act(async () => {})
  }
}

const $ = <T extends Element = HTMLElement>(sel: string) => host!.querySelector<T>(sel)
const buttons = () => [...host!.querySelectorAll<HTMLButtonElement>('button')]
const buttonByText = (text: string) => buttons().find((b) => b.textContent?.trim() === text)
const buttonByLabel = (label: string) => buttons().find((b) => b.getAttribute('aria-label') === label)
const noticeTexts = () => [...host!.querySelectorAll('.notice')].map((n) => n.textContent ?? '')

async function openMenu() {
  await act(async () => buttonByText(t('app.bestand'))!.click())
  return (label: string) => {
    const item = [...host!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.trim() === label)
    expect(item, label).toBeTruthy()
    return item!
  }
}

async function loadExampleWhileEditable() {
  const item = await openMenu()
  await act(async () => item(t('app.voorbeeldplanLaden')).click())
}

describe('App met licentie', () => {
  it('ADR-0007: een token met deviceMode shared in een personal build haalt het plan meteen weg en wist de opslag', async () => {
    localStorage.setItem('gezinsplan_page_size', 'A3')
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const shared: AppLicense = { kind: 'organisatie', status: { state: 'active', claims: { ...claims, deviceMode: 'shared' } }, updateNeeded: false, deviceMode: 'shared' }
    await act(async () => {
      root!.render(
        <LicenseContext.Provider value={shared}>
          <App />
        </LicenseContext.Provider>,
      )
    })
    expect(host.querySelector('.editor-pane')).toBeNull()
    expect(host.textContent).toContain(t('melding.sessionEnding'))
    await vi.waitFor(() => expect(localStorage.length).toBe(0))
    expect(sessionStorage.getItem('binnenzak_device_shared')).not.toBeNull()
  })

  it('A5: gratis (geen aanmelding): geen licentiemelding, alles werkt zoals nu', async () => {
    await renderApp(GRATIS)
    expect(noticeTexts().join(' ')).not.toMatch(/licentie|Alleen lezen/i)
    expect($('#license-read-only-title')).toBeNull()
    const item = await openMenu()
    expect(item(t('app.nieuwPlan')).disabled).toBe(false)
    expect(item(t('app.voorbeeldplanLaden')).disabled).toBe(false)
    // Bewerkbare velden staan er.
    expect(host!.querySelectorAll('.editor-pane input, .editor-pane [contenteditable="true"]').length).toBeGreaterThan(0)
  })

  it('A3: grace: waarschuwing met de datum, bewerken werkt', async () => {
    await renderApp(GRACE)
    expect(noticeTexts().some((n) => n.includes(GRACE_DATE))).toBe(true)
    expect($('#license-read-only-title')).toBeNull()
    expect(host!.querySelectorAll('.editor-pane input, .editor-pane [contenteditable="true"]').length).toBeGreaterThan(0)
  })

  it('A2: readonly: geen bewerkbare velden, ongedaan maken en opmerkingen uit, het plan blijft leesbaar', async () => {
    await renderApp(READONLY)
    expect($('#license-read-only-title')?.textContent).toBe(t('app.alleenLezen'))
    expect(host!.querySelectorAll('.editor-pane input, .editor-pane textarea, .editor-pane [contenteditable="true"]')).toHaveLength(0)
    expect(buttonByLabel(t('app.ongedaanMakenCtrlZ'))!.disabled).toBe(true)
    expect(buttonByLabel(t('app.opnieuwCtrlShiftZ'))!.disabled).toBe(true)
    const item = await openMenu()
    expect(item(t('app.nieuwPlan')).disabled).toBe(true)
    expect(item(t('app.voorbeeldplanLaden')).disabled).toBe(true)
    // Opmerkingen: het paneel opent, maar zonder invoerveld.
    await act(async () => document.body.click())
    await act(async () => buttonByLabel(t('opmerkingen.open'))!.click())
    expect(host!.querySelectorAll('.workspace textarea')).toHaveLength(0)
  })

  it('A1: readonly: een bestand openen werkt, en het plan is daarna leesbaar maar niet bewerkbaar', async () => {
    await renderApp(READONLY)
    let item = await openMenu()
    expect(item(t('app.openen')).disabled).toBe(false)
    await act(async () => item(t('app.openen')).click())
    const name = examplePlan().familyMember.name
    await vi.waitFor(() => expect(host!.querySelector('.editor-pane .doc')?.textContent).toContain(examplePlan().aspects[0].title))
    expect(host!.querySelectorAll('.editor-pane [contenteditable="true"], .editor-pane input')).toHaveLength(0)
    expect(name).toBeTruthy()
    item = await openMenu()
    expect(item(t('app.bewarenAlsBestand')).disabled).toBe(false)
  })

  it('A1: readonly: "Bewaren als bestand", PNG, SVG en afdrukken werken', async () => {
    await renderApp(READONLY)
    let item = await openMenu()
    for (const label of [t('app.bewarenAlsBestand'), t('opmerkingen.kopieZonder'), t('app.exporterenAlsPng'), t('app.exporterenAlsSvg')]) {
      expect(item(label).disabled, label).toBe(false)
    }
    await act(async () => item(t('app.bewarenAlsBestand')).click())
    await vi.waitFor(() => expect(saved).toHaveLength(1))
    expect(JSON.parse(saved[0])).toHaveProperty('payload')

    item = await openMenu()
    await act(async () => item(t('app.exporterenAlsPng')).click())
    await vi.waitFor(() => expect(toPng).toHaveBeenCalled())
    item = await openMenu()
    await act(async () => item(t('app.exporterenAlsSvg')).click())
    await vi.waitFor(() => expect(toSvg).toHaveBeenCalled())

    const print = buttonByText(t('app.afdrukken'))!
    expect(print.disabled).toBe(false)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await act(async () => print.click())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(window.print).toHaveBeenCalled()
  })

  it('A1: de bestaande alleen-lezen voor een nieuwer bestand blijft "Bewaren als bestand" uitzetten (aparte vlag)', async () => {
    await renderApp(GRATIS)
    const newer = fixture('toekomst/schema-99.binnenzak').text
    vi.stubGlobal('showOpenFilePicker', vi.fn(async () => [{
      kind: 'file',
      name: 'nieuwer.binnenzak',
      getFile: async () => new File([newer], 'nieuwer.binnenzak', { lastModified: 1 }),
    }]))
    let item = await openMenu()
    await act(async () => item(t('app.openen')).click())
    await vi.waitFor(() => expect($('#read-only-title')).not.toBeNull())
    item = await openMenu()
    expect(item(t('app.bewarenAlsBestand')).disabled).toBe(true)
  })

  it('A2: wisselt de licentie mid-sessie naar readonly, dan weigert de store elke wijziging die een editor nog stuurt', async () => {
    await renderApp(GRATIS)
    await loadExampleWhileEditable()
    const undo = buttonByLabel(t('app.ongedaanMakenCtrlZ'))!
    expect(undo.disabled).toBe(false)
    await act(async () => {
      root!.render(
        <LicenseContext.Provider value={READONLY}>
          <App />
        </LicenseContext.Provider>,
      )
    })
    expect(buttonByLabel(t('app.ongedaanMakenCtrlZ'))!.disabled).toBe(true)
    // Ctrl+Z buiten een tekstveld doet niets.
    const before = $('.editor-pane .doc')!.textContent
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })))
    expect($('.editor-pane .doc')!.textContent).toBe(before)
  })

  it('A4: de melding is bereikbaar met Alt+Shift+M en sluitbaar met het toetsenbord, in een live region', async () => {
    await renderApp(READONLY)
    const notice = [...host!.querySelectorAll('.notice')].find((n) => n.textContent?.includes(t('licentie.alleenLezen')))!
    expect(notice).toBeTruthy()
    expect(notice.closest('[aria-live="polite"]')).not.toBeNull()
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', altKey: true, shiftKey: true, bubbles: true })))
    const close = document.activeElement as HTMLButtonElement
    expect(notice.contains(close)).toBe(true)
    expect(close.tagName).toBe('BUTTON')
    expect(close.getAttribute('aria-label') || close.textContent).toBeTruthy()
    await act(async () => close.click())
    expect(noticeTexts().some((n) => n.includes(t('licentie.alleenLezen')))).toBe(false)
    // Een gesloten melding komt niet terug bij een nieuwe render met dezelfde state.
    await act(async () => {
      root!.render(
        <LicenseContext.Provider value={{ ...READONLY }}>
          <App />
        </LicenseContext.Provider>,
      )
    })
    expect(noticeTexts().some((n) => n.includes(t('licentie.alleenLezen')))).toBe(false)
  })

  it('maar één licentiemelding tegelijk', async () => {
    await renderApp(org({ state: 'grace', claims }, true))
    const texts = noticeTexts()
    expect(texts.filter((n) => n.includes(t('licentie.herladen')))).toHaveLength(1)
    expect(texts.some((n) => n.includes(GRACE_DATE))).toBe(false)
  })
})

// ---------------------------------------------------------------------------------------------
// useOrganisationLicense: start, vernieuwen, 12 uur en `online` (spec §5.3, §5.4).

function fakeSession(initial: LicenseSnapshot, after: LicenseSnapshot) {
  let snap = initial
  const listeners = new Set<(s: LicenseSnapshot) => void>()
  const publish = (s: LicenseSnapshot) => {
    snap = s
    listeners.forEach((l) => l(s))
    return s
  }
  const session: LicenseSession = {
    start: vi.fn(async () => publish(initial)),
    refresh: vi.fn(async () => publish(after)),
    restrictToMemory: vi.fn(),
    snapshot: () => snap,
    subscribe: (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
  }
  return session
}

describe('useOrganisationLicense', () => {
  const snapOf = (status: LicenseStatus, refreshFailed = false, deviceMode: LicenseSnapshot['deviceMode'] = null): LicenseSnapshot => ({
    status,
    updateNeeded: false,
    lastError: null,
    refreshFailed,
    deviceMode,
  })

  it('start uit de cache, vernieuwt meteen, en daarna elke 12 uur en bij online na een mislukte poging', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const session = fakeSession(snapOf({ state: 'readonly', claims: null, reason: 'geen-token' }), snapOf({ state: 'active', claims }, true))
    const seen: AppLicense[] = []
    function Probe() {
      seen.push(useOrganisationLicense({ getSsoToken: async () => 'x', shared: false, session }))
      return null
    }
    host = document.createElement('div')
    root = createRoot(host)
    await act(async () => root!.render(<Probe />))
    expect(seen[0]).toMatchObject({ kind: 'organisatie', starting: true })
    expect(session.start).toHaveBeenCalledTimes(1)
    expect(session.refresh).toHaveBeenCalledTimes(1)
    expect(seen.at(-1)).toMatchObject({ kind: 'organisatie', starting: false, status: { state: 'active' } })

    await act(async () => {
      vi.advanceTimersByTime(REFRESH_INTERVAL_MS)
    })
    expect(session.refresh).toHaveBeenCalledTimes(2)
    await act(async () => window.dispatchEvent(new Event('online')))
    expect(session.refresh).toHaveBeenCalledTimes(3)
  })

  it('geeft de modus uit de token door aan de app', async () => {
    const session = fakeSession(snapOf({ state: 'active', claims }, false, 'personal'), snapOf({ state: 'active', claims }, false, 'shared'))
    const seen: AppLicense[] = []
    function Probe() {
      seen.push(useOrganisationLicense({ getSsoToken: async () => 'x', shared: false, session }))
      return null
    }
    host = document.createElement('div')
    root = createRoot(host)
    await act(async () => root!.render(<Probe />))
    expect(licenseDeviceMode(seen.at(-1)!)).toBe('shared')
    expect(licenseDeviceMode(GRATIS)).toBeNull()
  })

  it('volgt een latere overgang naar shared: de lopende sessie gaat meteen naar het geheugen', async () => {
    const session = fakeSession(snapOf({ state: 'active', claims }), snapOf({ state: 'active', claims }))
    function Probe({ shared }: { shared: boolean }) {
      useOrganisationLicense({ getSsoToken: async () => 'x', shared, session })
      return null
    }
    host = document.createElement('div')
    root = createRoot(host)
    await act(async () => root!.render(<Probe shared={false} />))
    expect(session.restrictToMemory).not.toHaveBeenCalled()
    await act(async () => root!.render(<Probe shared />))
    expect(session.restrictToMemory).toHaveBeenCalled()
  })

  it('maakt in de modus shared geen token in localStorage aan en wist een restant', async () => {
    const { createAppLicenseSession } = await import('./license')
    localStorage.setItem('binnenzak_license_token', 'oud')
    const session = createAppLicenseSession({ getSsoToken: async () => { throw new Error('niet aangemeld') }, shared: true })
    expect(localStorage.getItem('binnenzak_license_token')).toBeNull()
    await session.start()
    await session.refresh()
    expect(localStorage.length).toBe(0)
  })
})

// ---------------------------------------------------------------------------------------------
// #107 deel 3: de bestaande regels per status, met een echte, getekende token uit de testkit en
// dezelfde weg als in de app (cache → verifyLicenseToken → licenseState → toAppLicense). Zo bewijzen
// de tests dat wat de shell als tegelstatus toont, overeenkomt met het gedrag van Gezinsplan.

describe('Gezinsplan per licentiestatus, met een token uit de testkit (#107)', () => {
  async function appLicenseVoor(claimsOverrides: Record<string, unknown> | 'zonder-apps' | null, nowSec: number) {
    const key = await generateTestKey('test-107')
    const storage = memoryStorage()
    if (claimsOverrides !== null) {
      const payload = validClaims(claimsOverrides === 'zonder-apps' ? {} : claimsOverrides)
      if (claimsOverrides === 'zonder-apps') delete payload.apps
      storage.setItem('binnenzak_license_token', await signTestToken(payload, key))
    }
    const session = createLicenseSession({
      app: 'gezinsplan',
      cache: createLicenseCache(storage),
      fetchToken: () => Promise.reject(new Error('geen netwerk in deze test')),
      jwks: parseJwks(jwksOf(key)),
      now: () => nowSec * 1000,
    })
    return toAppLicense(await session.start())
  }

  it('active: bewerken mag, geen melding', async () => {
    const l = await appLicenseVoor({}, T0 + DAY)
    expect(l).toMatchObject({ kind: 'organisatie', status: { state: 'active' } })
    expect(isLicenseReadOnly(l)).toBe(false)
    expect(licenseNotice(l)).toBeNull()
  })

  it('grace: een waarschuwing met de datum, bewerken mag', async () => {
    const l = await appLicenseVoor({}, T0 + 10 * DAY)
    expect(isLicenseReadOnly(l)).toBe(false)
    expect(licenseNotice(l)).toEqual({ id: 'licentie', tone: 'warning', text: t('licentie.gratie', { datum: GRACE_DATE }) })
  })

  it('readonly (verlopen): alleen-lezen, met de tekst voor geen geldige licentie', async () => {
    const l = await appLicenseVoor({}, T0 + 30 * DAY)
    expect(isLicenseReadOnly(l)).toBe(true)
    expect(licenseReadOnlyText(l)).toBe(t('licentie.alleenLezen'))
  })

  it('app-niet-in-licentie: alleen-lezen met de eigen tekst, ook als de token nog loopt', async () => {
    const l = await appLicenseVoor({ apps: ['netwerkkaart'] }, T0 + DAY)
    expect(l).toMatchObject({ status: { state: 'readonly', reason: 'app-niet-in-licentie' } })
    expect(isLicenseReadOnly(l)).toBe(true)
    expect(licenseNotice(l)?.text).toBe(t('licentie.nietInLicentie'))
  })

  it('ontbrekende token (B-39): alleen-lezen', async () => {
    const l = await appLicenseVoor(null, T0)
    expect(l).toMatchObject({ status: { state: 'readonly', reason: 'geen-token' } })
    expect(isLicenseReadOnly(l)).toBe(true)
  })

  it('bestaande token zonder claim apps: geweigerd, dus geen geldige token → alleen-lezen', async () => {
    const l = await appLicenseVoor('zonder-apps', T0 + DAY)
    expect(l).toMatchObject({ status: { state: 'readonly', claims: null, reason: 'geen-token' } })
    expect(isLicenseReadOnly(l)).toBe(true)
  })

  it('gratis (B-10): geen melding, bewerken mag', () => {
    expect(licenseNotice(GRATIS)).toBeNull()
    expect(isLicenseReadOnly(GRATIS)).toBe(false)
    expect(licenseReadOnlyText(GRATIS)).toBeNull()
  })
})
