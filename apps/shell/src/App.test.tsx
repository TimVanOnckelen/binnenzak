import { IDBFactory } from 'fake-indexeddb'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRecentStore, createSettingsStore, type DevicePolicy } from '@binnenzak/core'
import App from './App'
import { t } from './i18n'
import { createModeSource } from './policy'
import { cleanup, click, polyfillDialog, render, waitFor } from './test/render'

const PERSONAL: DevicePolicy = { mode: 'personal', idleTimeoutMs: 900_000, source: 'default' }
const SHARED: DevicePolicy = { mode: 'shared', idleTimeoutMs: 900_000, source: 'organisatie-config' }

beforeEach(polyfillDialog)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

function mount(policy: DevicePolicy, factory = new IDBFactory()) {
  const modeSource = createModeSource(policy.mode)
  const settings = createSettingsStore({ mode: modeSource.get, storage: () => localStorage })
  const wipe = vi.fn(async () => ({ ok: true, failed: [] }))
  // Een kanaal dat niets doet: deze tests gaan niet over berichten van andere tabbladen (session.test.tsx).
  const session = { openChannel: () => undefined, reload: vi.fn() }
  const r = render(
    <App policy={policy} modeSource={modeSource} settings={settings} wipe={wipe} recent={{ indexedDB: factory }} confirm={() => true} session={session} />,
  )
  return { ...r, wipe, factory }
}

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
