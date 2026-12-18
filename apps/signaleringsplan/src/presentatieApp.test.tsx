import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { t } from './i18n'

/* #183, na de review: de app is inert tijdens de presentatie, maar meldingen en dialogen blijven bereikbaar. */

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  vi.resetModules()
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  localStorage.clear()
  sessionStorage.clear()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

async function metVoorbeeld() {
  const { default: App } = await import('./App')
  const policy: DevicePolicy = { mode: 'shared', idleTimeoutMs: 15 * 60_000, source: 'organisatie-config' }
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policy} />))
  await vi.waitFor(() => expect(button(t('start.voorbeeld'))).toBeTruthy())
  await act(async () => button(t('start.voorbeeld'))!.click())
  await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
}

describe('knoppen in de app-balk (#222)', () => {
  it('toont Ongedaan maken (stil, aria-disabled) en Presenteren (hoofdknop) alleen bij een open plan', async () => {
    const { default: App } = await import('./App')
    const policy: DevicePolicy = { mode: 'shared', idleTimeoutMs: 15 * 60_000, source: 'organisatie-config' }
    root = createRoot(host)
    await act(async () => root!.render(<App policy={policy} />))
    await vi.waitFor(() => expect(button(t('start.voorbeeld'))).toBeTruthy())
    expect(host.querySelector('.app-balk-acties')).toBeNull()
    await act(async () => button(t('start.voorbeeld'))!.click())
    await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
    const acties = host.querySelector('.app-balk-acties')!
    const ongedaan = [...acties.querySelectorAll('button')].find((b) => b.textContent?.includes(t('app.ongedaanMaken')))!
    expect(ongedaan.getAttribute('aria-disabled')).toBe('true')
    expect(ongedaan.disabled).toBe(false)
    const presenteren = [...acties.querySelectorAll('button')].find((b) => b.textContent?.trim() === t('presentatie.start'))!
    expect(presenteren.className).toContain('btn-ink')
  })
})

describe('presentatie in de app', () => {
  it('zet inert en app-presenteert op de app tijdens de presentatie en haalt ze na het stoppen weg', async () => {
    await metVoorbeeld()
    const app = host.querySelector('.app')!
    expect(app.hasAttribute('inert')).toBe(false)
    expect(app.classList.contains('app-presenteert')).toBe(false)
    await act(async () => button(t('presentatie.start'))!.click())
    expect(host.querySelector('.app')!.hasAttribute('inert')).toBe(true)
    expect(host.querySelector('.app')!.classList.contains('app-presenteert')).toBe(true)
    expect(host.querySelector('.app')!.contains(host.querySelector('.presentatie'))).toBe(false)
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(host.querySelector('.app')!.hasAttribute('inert')).toBe(false)
    expect(host.querySelector('.app')!.classList.contains('app-presenteert')).toBe(false)
  })

  it('toont een melding tijdens de presentatie buiten de inerte app', async () => {
    await metVoorbeeld()
    // Het voorbeeld toont een vaste balk; een melding komt van de diagnoseknop (kopiëren mislukt of slaagt).
    const diagnose = button(t('app.diagnoseKopieren'))
    if (diagnose) await act(async () => diagnose.click())
    await act(async () => button(t('presentatie.start'))!.click())
    const zone = host.ownerDocument.querySelector('.notices')
    expect(zone).not.toBeNull()
    expect(zone!.textContent!.length).toBeGreaterThan(0)
    expect(zone!.closest('[inert]')).toBeNull()
    expect(zone!.closest('.app')).toBeNull()
    expect(host.ownerDocument.querySelector('.presentatie')!.closest('[inert]')).toBeNull()
  })
})
