import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { expectNothingStored, watchIndexedDb } from '../../../packages/core/src/testkit'
import { t } from './i18n'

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

async function render(mode: DevicePolicy['mode']) {
  const { default: App } = await import('./App')
  const policy: DevicePolicy = { mode, idleTimeoutMs: 15 * 60_000, source: mode === 'shared' ? 'organisatie-config' : 'default' }
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policy} />))
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

describe('gedeeld toestel', () => {
  it('een plan maken en sluiten opent geen IndexedDB, maakt geen sleutelring en schrijft niets in Web Storage', async () => {
    const watched = watchIndexedDb()
    await render('shared')
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    expect(host.textContent).toContain(t('opslag.tabblad'))
    await act(async () => button(t('app.nieuwPlan'))!.click())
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
    await vi.waitFor(() => expect(watched.opened.length).toBeGreaterThan(0))
    expect(button(t('app.passkey'))).toBeTruthy()
  })
})

describe('toegankelijke basis', () => {
  it('elke actie is een echte knop met een tekst, in een benoemde groep', async () => {
    watchIndexedDb()
    await render('shared')
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    const groep = host.querySelector('[role="group"]')
    expect(groep?.getAttribute('aria-label')).toBe(t('app.acties'))
    for (const b of host.querySelectorAll('button')) {
      expect(b.getAttribute('type')).toBe('button')
      expect(b.textContent?.trim()).not.toBe('')
    }
    expect(host.querySelector('h1')).not.toBeNull()
  })

})
