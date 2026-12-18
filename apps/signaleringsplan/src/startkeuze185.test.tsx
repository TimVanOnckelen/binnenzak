import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { t } from './i18n'
import App from './App'
import { chromeWindow } from './test/fakeFiles'

/*
 * #185, na de review van PR #217: de bevestiging "plan vervangen" komt vóór de keuze (de dialoog
 * blijft open, Annuleren verliest de keuze niet), een ongeldig sjabloon geeft een vaste melding,
 * en de focus staat na het kiezen op de plankop.
 */

const kapot = vi.hoisted(() => ({ aan: false }))
vi.mock('./sjablonen', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./sjablonen')>()
  return {
    ...echt,
    startsjabloon: (...args: Parameters<typeof echt.startsjabloon>) => {
      const env = echt.startsjabloon(...args)
      return kapot.aan ? { ...env, payload: { fasen: 'geen lijst', geheim: 'Jan Janssens' } } : env
    },
  }
})

let root: Root | undefined
let host: HTMLElement
const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  kapot.aan = false
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const click = async (text: string) => {
  const b = button(text)
  expect(b, text).toBeTruthy()
  await act(async () => b!.click())
}
const meldingen = () => document.querySelector('.notices')?.textContent ?? ''
const titel = () => host.querySelector('#plan-titel')

async function startMetPlan() {
  const confirm = vi.fn(() => true)
  vi.stubGlobal('confirm', confirm)
  root = createRoot(host)
  const files = createFileConnector({ window: chromeWindow().window })
  await act(async () => root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files }} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
  await click(t('app.nieuwPlan'))
  await click(t('sjabloon.leeg.titel'))
  await vi.waitFor(() => expect(titel()).not.toBeNull())
  return confirm
}

describe('keuze bij een bestaand plan', () => {
  it('vraagt de bevestiging vóór de keuze: de dialoog blijft open en Annuleren verliest de keuze niet', async () => {
    const confirm = await startMetPlan()
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.jongere.titel'))
    // De bevestiging staat boven de keuzedialoog, geen window.confirm.
    expect(confirm).not.toHaveBeenCalled()
    expect(button(t('app.vervangDoorgaan'))).toBeTruthy()
    expect(button(t('sjabloon.leeg.titel'))).toBeTruthy()
    const annuleer = document.querySelector('[role="alertdialog"] .btn-plain, [role="alertdialog"] button:not(.btn-danger)') as HTMLButtonElement
    expect(annuleer.textContent?.trim()).toBe(t('editor.annuleren'))
    await act(async () => annuleer.click())
    expect(button(t('app.vervangDoorgaan'))).toBeUndefined()
    expect(button(t('sjabloon.jongere.titel'))).toBeTruthy()
  })

  it('na bevestigen staat het nieuwe plan er en staat de focus op #plan-titel', async () => {
    await startMetPlan()
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.jongere.titel'))
    await click(t('app.vervangDoorgaan'))
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('plan-titel'))
    expect(button(t('sjabloon.jongere.titel'))).toBeUndefined()
  })
})

describe('focus en fouten', () => {
  it('na het kiezen op een leeg toestel staat de focus op #plan-titel', async () => {
    root = createRoot(host)
    await act(async () => root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }) }} />))
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.volwassen.titel'))
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('plan-titel'))
  })

  it('een ongeldig sjabloon geeft een vaste melding zonder inhoud en laat de app heel', async () => {
    kapot.aan = true
    root = createRoot(host)
    await act(async () => root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }) }} />))
    await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
    await click(t('app.nieuwPlan'))
    await click(t('sjabloon.volwassen.titel'))
    await vi.waitFor(() => expect(meldingen().length).toBeGreaterThan(0))
    expect(meldingen()).not.toContain('Janssens')
    expect(titel()).toBeNull()
    expect(button(t('app.nieuwPlan'))).toBeTruthy()
  })
})
