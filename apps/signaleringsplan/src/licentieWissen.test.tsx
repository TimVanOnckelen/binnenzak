import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy, WipeDeps, WipeResult } from '@binnenzak/core'
import type { AppKeyring } from '@binnenzak/connectors'
import { WIPED_EVENT } from '@binnenzak/ui'
import App from './App'
import { WIPE_DATABASES, escalateAndAnnounce, wipeAndAnnounce } from './deviceMode'
import { t } from './i18n'

/*
 * #187, na de review: het Signaleringsplan stuurt bij het wissen hetzelfde event als "Alles
 * wissen" in Gezinsplan (`binnenzak:gewist`), en wel vóór het wissen, zodat de licentiecache
 * gewist wordt en alleen nog in het geheugen bewaart (ADR-0001, ADR-0007).
 */

const OK: WipeResult = { ok: true, failed: [] }

let order: string[] = []
const onWiped = () => order.push('event')

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  window.removeEventListener(WIPED_EVENT, onWiped)
  order = []
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('wissen in de modus shared', () => {
  it('terug uit de back/forward-cache: eerst het event, dan het wissen', async () => {
    window.addEventListener(WIPED_EVENT, onWiped)
    const wipe = vi.fn(async (): Promise<WipeResult> => {
      order.push('wis')
      return OK
    })
    const deps = {} as WipeDeps
    await wipeAndAnnounce(deps, wipe)
    expect(order).toEqual(['event', 'wis'])
    expect(wipe).toHaveBeenCalledWith(deps)
  })

  it('de token legt shared op: eerst het event, dan escalateToShared met de databases van alle apps', async () => {
    window.addEventListener(WIPED_EVENT, onWiped)
    const escalate = vi.fn(async () => {
      order.push('wis')
      return OK
    })
    await escalateAndAnnounce({ announce: false }, escalate)
    expect(order).toEqual(['event', 'wis'])
    expect(escalate).toHaveBeenCalledWith({ announce: false, knownDatabases: WIPE_DATABASES })
  })
})

describe('Opnieuw beginnen op het ontgrendelscherm', () => {
  it('stuurt binnenzak:gewist vóór forgetEverything', async () => {
    window.addEventListener(WIPED_EVENT, onWiped)
    vi.stubGlobal('confirm', vi.fn(() => true))
    // jsdom kent location.reload niet en meldt dat op de console.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const keyring = {
      isLocked: async () => true,
      forgetEverything: vi.fn(async () => {
        order.push('wis')
      }),
    } as unknown as AppKeyring
    const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
    const host = document.createElement('div')
    root = createRoot(host)
    await act(async () => root!.render(<App policy={policy} services={{ keyring, store: {} as never, files: {} as never }} />))
    const knop = () => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === t('versleuteling.unlockStartOver'))
    await vi.waitFor(() => expect(knop()).toBeTruthy())
    await act(async () => knop()!.click())
    await vi.waitFor(() => expect(order).toEqual(['event', 'wis']))
  })
})
