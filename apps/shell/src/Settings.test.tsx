import { IDBFactory } from 'fake-indexeddb'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SETTING_KEYS, createSettingsStore, type DeviceMode, type WipeResult } from '@binnenzak/core'
import { KNOWN_DATABASES } from './apps'
import { t } from './i18n'
import { wipeEverything } from './policy'
import { Settings, type SettingsProps } from './Settings'
import { cleanup, click, polyfillDialog, render, waitFor } from './test/render'

// #106, shell.md §6 en §9.4 (I1, I2).
const NAAM = 'Sam Peeters'

beforeEach(polyfillDialog)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})

function mount(mode: DeviceMode, props: Partial<SettingsProps> = {}) {
  const settings = createSettingsStore({ mode: () => mode, storage: () => localStorage })
  const r = render(
    <Settings open onClose={() => {}} mode={mode} settings={settings} onWiped={() => {}} wipe={async () => ({ ok: true, failed: [] })} {...props} />,
  )
  const radio = (value: string) => r.container.querySelector<HTMLInputElement>(`input[value="${value}"]`)!
  const button = (text: string) => [...r.container.querySelectorAll('button')].find((b) => b.textContent === text)
  return { ...r, settings, radio, button }
}

function openDb(factory: IDBFactory, name: string) {
  return new Promise<void>((resolve, reject) => {
    const req = factory.open(name)
    req.onupgradeneeded = () => req.result.createObjectStore('s')
    req.onsuccess = () => {
      req.result.close()
      resolve()
    }
    req.onerror = () => reject(req.error)
  })
}

/** Een Cache Storage in het geheugen; jsdom heeft er geen. */
function fakeCaches(names: string[]) {
  const set = new Set(names)
  return {
    set,
    keys: vi.fn(async () => [...set]),
    delete: vi.fn(async (n: string) => set.delete(n)),
  }
}

describe('Settings: thema en standaardopslag', () => {
  it('blijven bewaard na herladen (nieuwe mount) in personal', () => {
    const a = mount('personal')
    act(() => a.radio('donker').click())
    act(() => a.radio('toestel').click())
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem(SETTING_KEYS.thema)).toBe('donker')
    expect(localStorage.getItem(SETTING_KEYS.opslag)).toBe('toestel')
    a.unmount()

    const b = mount('personal')
    expect(b.radio('donker').checked).toBe(true)
    expect(b.radio('toestel').checked).toBe(true)
  })

  it('licht en zoals het toestel zetten het juiste data-theme', () => {
    const a = mount('personal')
    act(() => a.radio('licht').click())
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    act(() => a.radio('systeem').click())
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('in shared: het opslagveld is uitgeschakeld en er wordt niets lokaal bewaard', () => {
    const local = vi.spyOn(Storage.prototype, 'setItem')
    const a = mount('shared')
    const fieldset = a.radio('toestel').closest('fieldset')!
    expect(fieldset.disabled).toBe(true)
    expect(a.container.textContent).toContain(t('shell.inst.opslagGedeeld'))
    act(() => a.radio('donker').click())
    act(() => a.radio('toestel').click())
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    // Storage.prototype dekt localStorage én sessionStorage.
    expect(local).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    a.unmount()
    // Na herladen staat het thema weer op "zoals het toestel": niets bleef bewaard.
    const b = mount('shared')
    expect(b.radio('systeem').checked).toBe(true)
  })

  it('aanmelden met de organisatie is uitgeschakeld met de tekst "binnenkort"', () => {
    const a = mount('personal')
    const btn = a.button(t('shell.inst.organisatie'))!
    expect(btn.disabled).toBe(true)
    expect(btn.parentElement!.textContent).toContain(t('shell.inst.binnenkort'))
  })

  // #107: de tekst bij "Gebruik" toont de keuze van het kiesscherm.
  it.each([
    [null, 'shell.inst.gebruikGeen'],
    ['gratis', 'shell.inst.gebruikGratis'],
    ['organisatie', 'shell.inst.gebruikOrganisatie'],
  ] as const)('gebruik %s: toont %s', (gebruik, key) => {
    if (gebruik) localStorage.setItem(SETTING_KEYS.gebruik, gebruik)
    const a = mount('personal')
    expect(a.container.textContent).toContain(t(key))
  })

  it('een ongeldige keuze telt als niet gekozen en wordt niet getoond', () => {
    localStorage.setItem(SETTING_KEYS.gebruik, NAAM)
    const a = mount('personal')
    expect(a.container.textContent).toContain(t('shell.inst.gebruikGeen'))
    expect(a.container.textContent).not.toContain(NAAM)
  })
})

describe('Settings: Alles wissen', () => {
  it('confirm false: niets gewist', async () => {
    const wipe = vi.fn(async (): Promise<WipeResult> => ({ ok: true, failed: [] }))
    localStorage.setItem(SETTING_KEYS.thema, 'donker')
    const a = mount('personal', { wipe, confirm: () => false })
    click(a.button(t('shell.inst.wissen')))
    await waitFor(() => expect(wipe).not.toHaveBeenCalled())
    expect(localStorage.getItem(SETTING_KEYS.thema)).toBe('donker')
  })

  it('confirm true: IndexedDB, localStorage, sessionStorage en Cache Storage zijn leeg', async () => {
    const factory = new IDBFactory()
    await openDb(factory, 'binnenzak-gezinsplan')
    await openDb(factory, 'binnenzak-gezinsplan-sleutels')
    await openDb(factory, 'binnenzak-recent')
    localStorage.setItem(SETTING_KEYS.thema, 'donker')
    localStorage.setItem('gezinsplan_page_size', 'A4')
    sessionStorage.setItem('binnenzak_open', '{}')
    const caches = fakeCaches(['x', 'binnenzak-shell-1'])
    const confirm = vi.fn(() => true)
    const onWiped = vi.fn()
    const a = mount('personal', {
      confirm,
      onWiped,
      wipe: () =>
        wipeEverything({
          indexedDB: factory,
          knownDatabases: KNOWN_DATABASES,
          localStorage: () => localStorage,
          sessionStorage: () => sessionStorage,
          caches,
        }),
    })
    click(a.button(t('shell.inst.wissen')))
    await waitFor(() => expect(onWiped).toHaveBeenCalled())
    expect(confirm).toHaveBeenCalledWith(t('shell.inst.wissenBevestig'))
    expect(await factory.databases()).toEqual([])
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(caches.set.size).toBe(0)
    expect(a.container.querySelector('[role="status"]')!.textContent).toBe(t('shell.inst.wissenGelukt'))
    // Het geheugen is ook terug naar de standaard.
    expect(a.radio('systeem').checked).toBe(true)
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('behoudt na het wissen de markering dat de licentie shared oplegde', async () => {
    sessionStorage.setItem('binnenzak_device_shared', '1')
    const result = await wipeEverything({ knownDatabases: [], sessionStorage: () => sessionStorage })
    expect(result.ok).toBe(true)
    expect(sessionStorage.getItem('binnenzak_device_shared')).toBe('1')
  })

  it('een mislukt wissen geeft een vaste tekst, zonder databasenaam of foutboodschap', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m))
    const broken = {
      databases: async () => [{ name: 'binnenzak-gezinsplan' }],
      deleteDatabase: () => {
        throw new DOMException(`binnenzak-gezinsplan ${NAAM}`, 'UnknownError')
      },
    }
    const a = mount('personal', {
      confirm: () => true,
      wipe: () => wipeEverything({ indexedDB: broken, knownDatabases: KNOWN_DATABASES, localStorage: () => localStorage }),
    })
    click(a.button(t('shell.inst.wissen')))
    await waitFor(() => expect(a.container.querySelector('[role="status"]')!.textContent).toBe(t('shell.inst.wissenMislukt')))
    expect(a.container.textContent).not.toContain('binnenzak-gezinsplan')
    expect(a.container.textContent).not.toContain(NAAM)
    for (const spy of spies) for (const call of spy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(NAAM)
      expect(JSON.stringify(call)).not.toContain('binnenzak-gezinsplan')
    }
  })

  it('de knop blijft focusbaar tijdens en na het wissen (WCAG 2.4.3), zonder dubbel wissen', async () => {
    let finish: (r: WipeResult) => void = () => {}
    const wipe = vi.fn(() => new Promise<WipeResult>((resolve) => (finish = resolve)))
    const a = mount('personal', { confirm: () => true, wipe })
    const btn = a.button(t('shell.inst.wissen'))!
    act(() => btn.focus())
    click(btn)
    await waitFor(() => expect(btn.getAttribute('aria-disabled')).toBe('true'))
    // Geen echt `disabled`: dan valt de focus weg uit de dialoog.
    expect(btn.disabled).toBe(false)
    expect(document.activeElement).toBe(btn)
    // Een tweede activering terwijl het wissen loopt, start geen tweede wipe.
    click(btn)
    expect(wipe).toHaveBeenCalledTimes(1)
    await act(async () => finish({ ok: true, failed: [] }))
    await waitFor(() => expect(a.container.querySelector('[role="status"]')!.textContent).toBe(t('shell.inst.wissenGelukt')))
    expect(btn.hasAttribute('aria-disabled')).toBe(false)
    expect(document.activeElement).toBe(btn)
  })

  it('een wipe die gooit, geeft ook de vaste tekst', async () => {
    const a = mount('personal', { confirm: () => true, wipe: () => Promise.reject(new Error(NAAM)) })
    click(a.button(t('shell.inst.wissen')))
    await waitFor(() => expect(a.container.querySelector('[role="status"]')!.textContent).toBe(t('shell.inst.wissenMislukt')))
    expect(a.container.textContent).not.toContain(NAAM)
  })
})
