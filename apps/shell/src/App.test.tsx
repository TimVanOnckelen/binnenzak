import { IDBFactory } from 'fake-indexeddb'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRecentStore, createSettingsStore, type DevicePolicy, type WipeResult } from '@binnenzak/core'
import type { LicenseClaims } from '@binnenzak/license'
import App from './App'
import { formatDate, t } from './i18n'
import { createModeSource } from './policy'
import type { ShellLicentie } from './session/index'
import { cleanup, click, polyfillDialog, render, waitFor } from './test/render'

const PERSONAL: DevicePolicy = { mode: 'personal', idleTimeoutMs: 900_000, source: 'default' }
const SHARED: DevicePolicy = { mode: 'shared', idleTimeoutMs: 900_000, source: 'organisatie-config' }

beforeEach(polyfillDialog)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

interface MountOpts {
  factory?: IDBFactory
  /** Standaard: de keuze "gratis" is al gemaakt, zoals na de eerste start (#107). */
  gebruik?: 'gratis' | 'organisatie' | null
  heeftAppData?: boolean
  licentie?: ShellLicentie
  now?: () => number
  storage?: Storage
}

function mount(policy: DevicePolicy, opts: MountOpts | IDBFactory = {}) {
  const { factory = new IDBFactory(), gebruik = 'gratis', heeftAppData, licentie, now, storage = localStorage } =
    opts instanceof IDBFactory ? { factory: opts } : opts
  const modeSource = createModeSource(policy.mode)
  const settings = createSettingsStore({ mode: modeSource.get, storage: () => storage })
  if (gebruik) settings.set('gebruik', gebruik)
  const wipe = vi.fn(async (): Promise<WipeResult> => ({ ok: true, failed: [] }))
  // Een kanaal dat niets doet: deze tests gaan niet over berichten van andere tabbladen (session.test.tsx).
  const session = { openChannel: () => undefined, reload: vi.fn() }
  const r = render(
    <App
      policy={policy}
      modeSource={modeSource}
      settings={settings}
      wipe={wipe}
      recent={{ indexedDB: factory }}
      confirm={() => true}
      session={session}
      heeftAppData={heeftAppData}
      licentie={licentie}
      now={now}
    />,
  )
  return { ...r, wipe, factory, settings }
}

const gratisKnop = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('button[data-keuze="gratis"]')

describe('App (launcher)', () => {
  it('toont kop, tegels en de recente lijst in personal', async () => {
    const { container } = mount(PERSONAL)
    expect(container.querySelector('header')).not.toBeNull()
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.titel'))
    expect(container.querySelector('a[href="/gezinsplan/"]')).not.toBeNull()
    await waitFor(() => expect(container.querySelector('#recent-kop')).not.toBeNull())
  })

  it('in shared: melding over het gedeelde toestel en geen recente lijst', () => {
    const { container } = mount(SHARED)
    expect(container.textContent).toContain(t('shell.gedeeld'))
    expect(container.querySelector('#recent-kop')).toBeNull()
  })

  it('opent de instellingen in een dialoog en geeft de focus terug bij sluiten', () => {
    const { container } = mount(PERSONAL)
    const open = [...container.querySelectorAll('button')].find((b) => b.textContent === t('shell.instellingen'))!
    open.focus()
    click(open)
    const dialog = container.querySelector('dialog')!
    expect(dialog.hasAttribute('open')).toBe(true)
    click(dialog.querySelector(`button[aria-label="${t('shell.inst.sluiten')}"]`))
    expect(dialog.hasAttribute('open')).toBe(false)
    expect(document.activeElement).toBe(open)
  })

  it('na Alles wissen is de lijst leeg, zonder binnenzak-recent opnieuw aan te maken', async () => {
    const factory = new IDBFactory()
    const recent = createRecentStore({ app: 'gezinsplan', mode: () => 'personal', indexedDB: factory, log: () => {} })
    await recent.add({ kind: 'indexeddb', key: '00000000-0000-4000-8000-000000000001' })
    recent.close()
    const { container, wipe } = mount(PERSONAL, factory)
    await waitFor(() => expect(container.querySelectorAll('.recent-list > li')).toHaveLength(1))
    wipe.mockImplementation(async () => {
      await new Promise<void>((resolve) => {
        const req = factory.deleteDatabase('binnenzak-recent')
        req.onsuccess = () => resolve()
      })
      return { ok: true, failed: [] }
    })
    const open = vi.spyOn(factory, 'open')
    act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === t('shell.instellingen'))!.click())
    click([...container.querySelectorAll('dialog button')].find((b) => b.textContent === t('shell.inst.wissen')))
    await waitFor(() => expect(container.textContent).toContain(t('shell.recent.leeg')))
    expect(wipe).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    expect(await factory.databases()).toEqual([])
  })
})

// #107 deel 1, shell.md §3 en §9.3 K1 tot K3.
describe('App: kiesscherm', () => {
  it('K1: eerste start zonder keuze en zonder plannen: het kiesscherm, niet de launcher', () => {
    const { container } = mount(PERSONAL, { gebruik: null })
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.kies.titel'))
    expect(container.querySelector('.tiles')).toBeNull()
  })

  it('K2: "Gratis" toont de launcher, bewaart de keuze en zet de focus op de h1 van de launcher', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const { container } = mount(PERSONAL, { gebruik: null })
      click(gratisKnop(container))
      const h1 = container.querySelector('h1')!
      expect(h1.textContent).toBe(t('shell.titel'))
      expect(document.activeElement).toBe(h1)
      expect(localStorage.getItem('binnenzak_gebruik')).toBe('gratis')
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('K2: de gratis keuze blijft na een nieuwe mount met dezelfde localStorage (personal)', () => {
    const eerste = mount(PERSONAL, { gebruik: null })
    click(gratisKnop(eerste.container))
    eerste.unmount()
    const { container } = mount(PERSONAL, { gebruik: null })
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.titel'))
    expect(gratisKnop(container)).toBeNull()
  })

  it('K3: in shared komt het kiesscherm terug, en er wordt niets naar localStorage geschreven', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const eerste = mount(SHARED, { gebruik: null })
    expect(eerste.container.textContent).toContain(t('shell.kies.gedeeld'))
    click(gratisKnop(eerste.container))
    expect(eerste.container.querySelector('h1')!.textContent).toBe(t('shell.titel'))
    eerste.unmount()
    const { container } = mount(SHARED, { gebruik: null })
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.kies.titel'))
    expect(set).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
  })

  it('B-48: staan er al plannen op het toestel, dan geen kiesscherm', () => {
    const { container } = mount(PERSONAL, { gebruik: null, heeftAppData: true })
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.titel'))
  })

  // Review #107: na "Alles wissen" moet de shell de lege store volgen, niet de keuze van voor het wissen.
  const wisAlles = (container: HTMLElement) => {
    act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === t('shell.instellingen'))!.click())
    click([...container.querySelectorAll('dialog button')].find((b) => b.textContent === t('shell.inst.wissen')))
  }

  it('na Alles wissen (gelukt) komt het kiesscherm terug, met de melding en de focus op de titel', async () => {
    const { container, wipe } = mount(PERSONAL, { heeftAppData: true })
    expect(container.querySelector('.tiles')).not.toBeNull()
    // Zoals wipeOrigin: localStorage is leeg na het wissen.
    wipe.mockImplementation(async () => {
      localStorage.clear()
      return { ok: true, failed: [] }
    })
    wisAlles(container)
    await waitFor(() => expect(container.querySelector('h1')!.textContent).toBe(t('shell.kies.titel')))
    expect(container.querySelector('.tiles')).toBeNull()
    expect(container.querySelector('dialog')).toBeNull()
    expect(container.querySelector('[role="status"]')!.textContent).toBe(t('shell.inst.wissenGelukt'))
    expect(document.activeElement).toBe(container.querySelector('h1'))
    // De nieuwe keuze werkt gewoon opnieuw.
    click(gratisKnop(container))
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.titel'))
  })

  it('na Alles wissen in shared komt het kiesscherm ook terug', async () => {
    const { container } = mount(SHARED, { gebruik: 'gratis' })
    wisAlles(container)
    await waitFor(() => expect(container.querySelector('h1')!.textContent).toBe(t('shell.kies.titel')))
    expect(container.querySelector('.tiles')).toBeNull()
  })

  it('na Alles wissen met organisatie en licentie: het kiesscherm, zonder melding uit de oude licentie', async () => {
    const claims = {
      sub: '00000000-0000-4000-8000-000000000001',
      tid: '00000000-0000-4000-8000-0000000000aa',
      apps: ['gezinsplan'],
      tier: 'tot-25',
      deviceMode: 'personal',
      features: [],
      iat: 1_796_860_800,
      exp: 1_796_860_800 + 7 * 86_400,
      graceUntil: 1_796_860_800 + 21 * 86_400,
    } as LicenseClaims
    // In de gratieperiode: de kop toont een melding zolang de licentie geldt.
    const { container, wipe } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims }, now: () => (1_796_860_800 + 10 * 86_400) * 1000 })
    expect(container.querySelector('.shell-licentie')).not.toBeNull()
    wipe.mockImplementation(async () => {
      localStorage.clear()
      return { ok: true, failed: [] }
    })
    wisAlles(container)
    await waitFor(() => expect(container.querySelector('h1')!.textContent).toBe(t('shell.kies.titel')))
    expect(container.querySelector('.shell-licentie')).toBeNull()
  })

  it('na Alles wissen (mislukt) blijft de launcher met de foutmelding in de dialoog', async () => {
    const { container, wipe } = mount(PERSONAL, { heeftAppData: true })
    wipe.mockImplementation(async () => ({ ok: false, failed: ['indexeddb'] }))
    wisAlles(container)
    await waitFor(() => expect(container.querySelector('dialog')!.textContent).toContain(t('shell.inst.wissenMislukt')))
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.titel'))
    expect(container.querySelector('.tiles')).not.toBeNull()
  })

  it('een ongeldige bewaarde keuze telt als niet gezet', () => {
    localStorage.setItem('binnenzak_gebruik', 'Sam Peeters')
    const { container } = mount(PERSONAL, { gebruik: null })
    expect(container.querySelector('h1')!.textContent).toBe(t('shell.kies.titel'))
    expect(container.textContent).not.toContain('Sam Peeters')
  })
})

// #107 deel 3, shell.md §5.2.
describe('App: tegels en kop volgens de licentie', () => {
  const DAY = 24 * 60 * 60
  const T0 = 1_796_860_800
  const claims = (apps: string[]): LicenseClaims => ({
    sub: '00000000-0000-4000-8000-000000000001',
    tid: '00000000-0000-4000-8000-0000000000aa',
    apps,
    tier: 'tot-25',
    deviceMode: 'personal',
    features: [],
    iat: T0,
    exp: T0 + 7 * DAY,
    graceUntil: T0 + 21 * DAY,
  })
  const at = (sec: number) => () => sec * 1000

  it('organisatie, token zonder gezinsplan: de tegel is geen link', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['netwerkkaart']) }, now: at(T0) })
    expect(container.querySelector('a[href="/gezinsplan/"]')).toBeNull()
    expect(container.querySelector('li[data-app="gezinsplan"]')!.textContent).toContain(t('shell.tegel.nietInAbonnement'))
  })

  it('organisatie, active: link en geen melding in de kop', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['gezinsplan']) }, now: at(T0 + DAY) })
    expect(container.querySelector('a[href="/gezinsplan/"]')).not.toBeNull()
    expect(container.querySelector('.shell-licentie')).toBeNull()
  })

  it('organisatie, grace: één melding met de datum in de kop', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['gezinsplan']) }, now: at(T0 + 10 * DAY) })
    const meldingen = container.querySelectorAll('.shell-licentie')
    expect(meldingen).toHaveLength(1)
    expect(meldingen[0].textContent).toBe(t('shell.licentie.gratie', { datum: formatDate(new Date((T0 + 21 * DAY) * 1000)) }))
    expect(container.querySelector('a[href="/gezinsplan/"]')).not.toBeNull()
  })

  it('organisatie, readonly: één melding in de kop, de tegel blijft een link', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['gezinsplan']) }, now: at(T0 + 30 * DAY) })
    expect(container.querySelectorAll('.shell-licentie')).toHaveLength(1)
    expect(container.querySelector('.shell-licentie')!.textContent).toBe(t('shell.licentie.alleenLezen'))
    expect(container.querySelector('a[href="/gezinsplan/"]')).not.toBeNull()
  })

  it('organisatie, readonly: de tegel zegt dat je de app kan openen om te lezen en te exporteren', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['gezinsplan']) }, now: at(T0 + 30 * DAY) })
    const link = container.querySelector('a[href="/gezinsplan/"]')!
    // In de link zelf: zo hoort ook een schermlezer het bij de naam van de tegel.
    expect(link.textContent).toContain(t('shell.tegel.alleenLezen'))
    expect(container.querySelector('.shell-licentie')!.textContent).toMatch(/openen/)
  })

  it('organisatie zonder geldige token: kop en tegel zeggen alleen lezen, de tegel blijft een link', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: null }, now: at(T0) })
    expect(container.querySelector('.shell-licentie')!.textContent).toBe(t('shell.licentie.alleenLezen'))
    expect(container.querySelector('a[href="/gezinsplan/"]')!.textContent).toContain(t('shell.tegel.alleenLezen'))
  })

  it('organisatie, active en grace: geen alleen-lezen op de tegel', () => {
    for (const sec of [T0 + DAY, T0 + 10 * DAY]) {
      const { container, unmount } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['gezinsplan']) }, now: at(sec) })
      expect(container.querySelector('a[href="/gezinsplan/"]')!.textContent).not.toContain(t('shell.tegel.alleenLezen'))
      unmount()
    }
  })

  it('gratis (B-10): geen licentiemelding en Gezinsplan is een link, ook met een token zonder gezinsplan', () => {
    const { container } = mount(PERSONAL, { gebruik: 'gratis', licentie: { claims: claims([]) }, now: at(T0) })
    expect(container.querySelector('.shell-licentie')).toBeNull()
    expect(container.querySelector('a[href="/gezinsplan/"]')).not.toBeNull()
  })

  // #186: de tegel van het Signaleringsplan volgt de claim `apps` (shell.md §5.2, ADR-0005).
  it('organisatie, token met alleen gezinsplan: Signaleringsplan is niet in het abonnement', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['gezinsplan']) }, now: at(T0 + DAY) })
    expect(container.querySelector('a[href="/signaleringsplan/"]')).toBeNull()
    const tile = container.querySelector('li[data-app="signaleringsplan"]')!
    expect(tile.textContent).toBe(t('shell.app.signaleringsplan') + t('shell.tegel.nietInAbonnement'))
    expect(tile.querySelector('a, button, [tabindex]')).toBeNull()
    expect(container.querySelector('a[href="/gezinsplan/"]')).not.toBeNull()
  })

  it('organisatie, token met alleen signaleringsplan: Signaleringsplan is een link, Gezinsplan niet', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['signaleringsplan']) }, now: at(T0 + DAY) })
    expect(container.querySelector('li[data-app="signaleringsplan"] a')!.getAttribute('href')).toBe('/signaleringsplan/')
    expect(container.querySelector('a[href="/gezinsplan/"]')).toBeNull()
    expect(container.querySelector('.shell-licentie')).toBeNull()
  })

  it('organisatie, token met alleen signaleringsplan: de kop toont grace en readonly', () => {
    const grace = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['signaleringsplan']) }, now: at(T0 + 10 * DAY) })
    expect(grace.container.querySelectorAll('.shell-licentie')).toHaveLength(1)
    expect(grace.container.querySelector('.shell-licentie')!.textContent).toBe(
      t('shell.licentie.gratie', { datum: formatDate(new Date((T0 + 21 * DAY) * 1000)) }),
    )
    grace.unmount()
    const ro = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['signaleringsplan']) }, now: at(T0 + 30 * DAY) })
    expect(ro.container.querySelector('.shell-licentie')!.textContent).toBe(t('shell.licentie.alleenLezen'))
    expect(ro.container.querySelector('li[data-app="signaleringsplan"] a')!.textContent).toContain(t('shell.tegel.alleenLezen'))
  })

  it('geen tenant-ID, gebruikers-ID of tier in de kop', () => {
    const { container } = mount(PERSONAL, { gebruik: 'organisatie', licentie: { claims: claims(['gezinsplan']) }, now: at(T0 + 10 * DAY) })
    const c = claims([])
    for (const geheim of [c.sub, c.tid, c.tier]) expect(container.textContent).not.toContain(geheim)
  })
})
