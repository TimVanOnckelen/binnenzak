import { IDBFactory } from 'fake-indexeddb'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LICENSE_SHARED_KEY,
  RECENT_DATABASE,
  SESSION_CHANNEL,
  createRecentStore,
  createSettingsStore,
  type DevicePolicy,
  type SessionChannel,
} from '@binnenzak/core'
import App from './App'
import { t } from './i18n'
import { createModeSource, escalateShell, shellWipeDeps, wipeEverything } from './policy'
import type { ShellSessionDeps } from './session'
import { cleanup, click, flush, polyfillDialog, render, waitFor } from './test/render'

// #106, ADR-0007, B-01, B-46, shell.md §4.5: de shell volgt de toestelmodus tijdens de sessie.
const MIN = 60_000
const PERSONAL: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * MIN, source: 'default' }
const SHARED: DevicePolicy = { mode: 'shared', idleTimeoutMs: 15 * MIN, source: 'organisatie-config' }
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

beforeEach(polyfillDialog)
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

/** Een nagebootst kanaal: zo komt een bericht "van een ander tabblad" deterministisch binnen. */
function fakeChannels() {
  const channels: (SessionChannel & { closed: boolean })[] = []
  const openChannel = () => {
    const c = {
      onmessage: null as SessionChannel['onmessage'],
      postMessage: vi.fn(),
      closed: false,
      close() {
        this.closed = true
      },
    }
    channels.push(c)
    return c
  }
  const send = (data: unknown) =>
    act(() => {
      for (const c of channels) if (!c.closed) c.onmessage?.(new MessageEvent('message', { data }))
    })
  return { channels, openChannel, send }
}

interface MountOptions {
  factory?: IDBFactory
  session?: ShellSessionDeps
}

function mount(policy: DevicePolicy, { factory = new IDBFactory(), session }: MountOptions = {}) {
  const modeSource = createModeSource(policy.mode)
  const settings = createSettingsStore({ mode: modeSource.get, storage: () => localStorage })
  // De keuze is al gemaakt (#107): deze tests gaan over de launcher, niet over het kiesscherm.
  settings.set('gebruik', 'gratis')
  const wipe = vi.fn(async () => ({ ok: true, failed: [] }))
  const r = render(
    <App
      policy={policy}
      modeSource={modeSource}
      settings={settings}
      wipe={wipe}
      recent={{ indexedDB: factory }}
      confirm={() => true}
      session={session}
    />,
  )
  return { ...r, modeSource, settings, factory }
}

async function seed(factory: IDBFactory) {
  const store = createRecentStore({ app: 'gezinsplan', mode: () => 'personal', indexedDB: factory, log: () => {} })
  await store.add({ kind: 'indexeddb', key: uuid(1) })
  store.close()
}

const items = (c: HTMLElement) => [...c.querySelectorAll('.recent-list > li')]
const openSettings = (c: HTMLElement) =>
  click([...c.querySelectorAll('button')].find((b) => b.textContent === t('shell.instellingen')))
const chooseDonker = (c: HTMLElement) =>
  click([...c.querySelectorAll<HTMLInputElement>('dialog input[type="radio"]')].find((i) => i.value === 'donker'))

describe('escalatie naar shared vanuit een ander tabblad', () => {
  it('wist de shell (IndexedDB, localStorage), markeert het tabblad en herlaadt', async () => {
    const factory = new IDBFactory()
    await seed(factory)
    localStorage.setItem('binnenzak_thema', 'donker')
    const { channels, openChannel, send } = fakeChannels()
    const reload = vi.fn()
    const escalate = vi.fn(() => escalateShell({ ...shellWipeDeps(false), indexedDB: factory, caches: undefined }))
    const { container, modeSource } = mount(PERSONAL, { factory, session: { openChannel, escalate, reload } })
    await waitFor(() => expect(items(container)).toHaveLength(1))

    send({ type: 'gedeeld' })
    // Meteen: de modus is shared (er wordt niets meer bewaard) en de lijst is van het scherm.
    expect(modeSource.get()).toBe('shared')
    expect(container.querySelector('.recent-list')).toBeNull()
    expect(container.querySelector('[role="status"]')!.textContent).toBe(t('shell.sessie.wissen'))

    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(escalate).toHaveBeenCalledTimes(1)
    expect(await factory.databases()).toEqual([])
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBe('1')
    // Niet opnieuw uitzenden: het bericht is al bij alle tabbladen.
    for (const c of channels) expect(c.postMessage).not.toHaveBeenCalled()
  })

  it('luistert op hetzelfde BroadcastChannel als Gezinsplan', async () => {
    const reload = vi.fn()
    const escalate = vi.fn(async () => ({ ok: true, failed: [] }))
    mount(PERSONAL, { session: { escalate, reload } })
    // Een echt tweede kanaal, zoals een ander tabblad het opent.
    const other = new BroadcastChannel(SESSION_CHANNEL)
    other.postMessage({ type: 'gedeeld' })
    other.close()
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(escalate).toHaveBeenCalledTimes(1)
  })

  it('na de escalatie schrijven de instellingen niet meer naar localStorage', async () => {
    const { openChannel, send } = fakeChannels()
    // Het wissen blijft hangen: zo kan de test zien wat er intussen nog gebeurt.
    const escalate = vi.fn(() => new Promise<never>(() => {}))
    const { settings } = mount(PERSONAL, { session: { openChannel, escalate, reload: vi.fn() } })
    // De gratis keuze van mount() staat al in localStorage; deze test gaat over wat er daarna komt.
    localStorage.clear()
    send({ type: 'gedeeld' })
    settings.set('thema', 'donker')
    expect(localStorage.length).toBe(0)
  })

  it('negeert valse en onbekende berichten', async () => {
    const { openChannel, send } = fakeChannels()
    const reload = vi.fn()
    const escalate = vi.fn(async () => ({ ok: true, failed: [] }))
    const end = vi.fn(async () => ({ ok: true, failed: [] }))
    const { modeSource } = mount(PERSONAL, { session: { openChannel, escalate, end, reload } })
    for (const data of [{ type: 'gedeeld', extra: 1 }, 'gedeeld', null, { type: 'Gedeeld' }, { type: 'licentie' }]) send(data)
    await flush()
    expect(modeSource.get()).toBe('personal')
    expect(escalate).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('in personal negeert de shell "beeindigd": afmelden wist daar geen plannen (shell.md §4.4)', async () => {
    const { openChannel, send } = fakeChannels()
    const reload = vi.fn()
    const end = vi.fn(async () => ({ ok: true, failed: [] }))
    mount(PERSONAL, { session: { openChannel, end, reload } })
    send({ type: 'beeindigd' })
    await flush()
    expect(end).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('afmelden in een ander tabblad (shared)', () => {
  it('wist alles, ook sessionStorage, behoudt de markering van de licentie en herlaadt', async () => {
    localStorage.setItem('restant', 'x')
    sessionStorage.setItem('msal.iets', 'token')
    sessionStorage.setItem(LICENSE_SHARED_KEY, '1')
    const factory = new IDBFactory()
    const { openChannel, send, channels } = fakeChannels()
    const reload = vi.fn()
    const end = vi.fn(() => wipeEverything({ ...shellWipeDeps(true), indexedDB: factory, caches: undefined }))
    const { container } = mount(SHARED, { factory, session: { openChannel, end, reload } })
    send({ type: 'beeindigd' })
    expect(container.querySelector('[role="status"]')!.textContent).toBe(t('shell.sessie.wissen'))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(end).toHaveBeenCalledTimes(1)
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.getItem('msal.iets')).toBeNull()
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBe('1')
    for (const c of channels) expect(c.postMessage).not.toHaveBeenCalled()
  })
})

describe('shared: niets blijvend', () => {
  it('geen binnenzak-recent en niets in localStorage, ook niet na een themakeuze', async () => {
    const factory = new IDBFactory()
    const open = vi.spyOn(factory, 'open')
    const { container } = mount(SHARED, { factory, session: { openChannel: fakeChannels().openChannel, reload: vi.fn() } })
    openSettings(container)
    chooseDonker(container)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    await flush()
    expect(localStorage.length).toBe(0)
    expect(open).not.toHaveBeenCalled()
    expect((await factory.databases()).map((d) => d.name)).not.toContain(RECENT_DATABASE)
    document.documentElement.removeAttribute('data-theme')
  })

  it('in personal blijft de themakeuze wel bewaard (controle op de test)', () => {
    const { container } = mount(PERSONAL, { session: { openChannel: fakeChannels().openChannel, reload: vi.fn() } })
    openSettings(container)
    chooseDonker(container)
    expect(localStorage.getItem('binnenzak_thema')).not.toBeNull()
    document.documentElement.removeAttribute('data-theme')
  })
})

describe('inactiviteit in shared', () => {
  beforeEach(() => vi.useFakeTimers())
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })

  it('waarschuwt na 14 minuten en wist na 15 minuten, alleen dit tabblad (B-46)', async () => {
    const { openChannel, channels } = fakeChannels()
    const reload = vi.fn()
    const end = vi.fn(async () => ({ ok: true, failed: [] }))
    const { container } = mount(SHARED, { session: { openChannel, end, reload } })
    await advance(14 * MIN - 1_000)
    expect(container.querySelector('dialog.idle-warning[open]')).toBeNull()
    await advance(1_000)
    const warning = container.querySelector('dialog.idle-warning[open]')!
    expect(warning).not.toBeNull()
    expect(warning.getAttribute('role')).toBe('alertdialog')
    expect(end).not.toHaveBeenCalled()
    await advance(MIN)
    expect(end).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
    // Activiteit en het wissen na inactiviteit gaan niet naar andere tabbladen.
    for (const c of channels) expect(c.postMessage).not.toHaveBeenCalled()
  })

  it('"Ik werk verder" verlengt; gewone activiteit vóór de waarschuwing ook', async () => {
    const reload = vi.fn()
    const end = vi.fn(async () => ({ ok: true, failed: [] }))
    const { container } = mount(SHARED, { session: { openChannel: fakeChannels().openChannel, end, reload } })
    await advance(10 * MIN)
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    })
    await advance(14 * MIN)
    click(container.querySelector('dialog.idle-warning button'))
    expect(container.querySelector('dialog.idle-warning[open]')).toBeNull()
    await advance(14 * MIN + 59_000)
    expect(end).not.toHaveBeenCalled()
    await advance(1_000)
    expect(end).toHaveBeenCalledTimes(1)
  })

  it('in personal loopt er geen timer', async () => {
    const reload = vi.fn()
    const end = vi.fn(async () => ({ ok: true, failed: [] }))
    mount(PERSONAL, { session: { openChannel: fakeChannels().openChannel, end, reload } })
    await advance(60 * MIN)
    expect(end).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})
