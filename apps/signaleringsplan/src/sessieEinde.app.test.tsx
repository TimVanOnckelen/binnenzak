import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { t } from './i18n'
import type { AppServices } from './App'
import { safariWindow } from './test/fakeFiles'

/*
 * #188, na de review: één keer "Toch downloaden" geeft één download, `end()` blijft nooit hangen,
 * een mislukte "Alles wissen" mount PlanScreen niet opnieuw, en de melding "Alles wordt gewist…"
 * staat in een live-regio die er al was, met de focus erop (WCAG 4.1.3 en 2.4.3).
 */

const wis = vi.hoisted(() => ({ ok: true }))

// De echte dialoog roept onSave maar één keer aan en sluit dan. Deze stub roept hem twee keer aan,
// zoals een latere wijziging of een dubbele klik dat zou kunnen.
vi.mock('@binnenzak/ui', async (orig) => {
  const echt = await orig<typeof import('@binnenzak/ui')>()
  return {
    ...echt,
    PassphraseDialogView: (props: { onSave: (text: string) => void }) => (
      <button
        type="button"
        onClick={() => {
          props.onSave('{"versleuteld":true}')
          props.onSave('{"versleuteld":true}')
        }}
      >
        dubbel bewaren
      </button>
    ),
  }
})

vi.mock('./deviceMode', async (orig) => {
  const echt = await orig<typeof import('./deviceMode')>()
  return {
    ...echt,
    wipeEverything: vi.fn(async (o: Parameters<typeof echt.wipeEverything>[0]) =>
      wis.ok ? echt.wipeEverything({ ...o, wipe: async () => ({ ok: true, failed: [] }) }) : { ok: false, failed: ['indexeddb'] },
    ),
  }
})

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom kent <dialog>.showModal en close niet.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
})

beforeEach(() => {
  wis.ok = true
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

const policyOf = (mode: DevicePolicy['mode']): DevicePolicy => ({
  mode,
  idleTimeoutMs: 15 * 60_000,
  source: mode === 'shared' ? 'organisatie-config' : 'default',
})

async function render(mode: DevicePolicy['mode'], services: AppServices) {
  const { default: App } = await import('./App')
  root = createRoot(host)
  await act(async () => root!.render(<App policy={policyOf(mode)} services={services} />))
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const inDialog = (text: string) =>
  [...document.querySelectorAll('dialog[role="alertdialog"] button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined
const click = async (el: HTMLElement | undefined, label = '') => {
  expect(el, label).toBeTruthy()
  await act(async () => el!.click())
}
const eindRegio = () => document.querySelector<HTMLElement>('p[role="status"][tabindex="-1"]')
const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))

async function newPlan() {
  await click(button(t('app.nieuwPlan')), 'nieuw plan')
  await click(button(t('sjabloon.leeg.titel')), 'leeg plan')
  await vi.waitFor(() => expect(host.querySelector('#plan-titel')).not.toBeNull())
}

async function afmelden() {
  await click(button(t('sessie.afmelden')), 'afmelden')
  await click(inDialog(t('sessie.afmelden')), 'bevestigen')
}

describe('de dialoog van de wachtwoordzin (downloadConfirmed)', () => {
  it('één keer "Toch downloaden" geeft één download, ook als onSave twee keer komt', async () => {
    const fake = safariWindow()
    await render('shared', { files: createFileConnector({ window: fake.window }), navigate: vi.fn(), openChannel: () => undefined })
    await newPlan()
    await click(button(t('app.bewarenVersleuteld')))
    await click(inDialog(t('download.tochDownloaden')))
    await click(button('dubbel bewaren'))
    await settle()
    expect(fake.downloads).toHaveLength(1)
  })
})

describe('end(): nooit een leeg scherm zonder uitweg', () => {
  it('gooit navigate een fout, dan herlaadt de app toch', async () => {
    const reload = vi.fn()
    const navigate = vi.fn(() => {
      throw new Error('navigatie geweigerd')
    })
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate, openChannel: () => undefined, reload })
    await newPlan()
    await afmelden()
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(host.querySelector('#plan-titel')).toBeNull()
  })

  it('gooit ook het herladen een fout, dan een vaste melding met "Opnieuw laden"', async () => {
    const reload = vi.fn(() => {
      throw new Error('herladen geweigerd')
    })
    const navigate = vi.fn(() => {
      throw new Error('navigatie geweigerd')
    })
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate, openChannel: () => undefined, reload })
    await afmelden()
    await vi.waitFor(() => expect(eindRegio()?.textContent).toBe(t('sessie.herladenMislukt')))
    expect(host.querySelector('#plan-titel')).toBeNull()
    await click(button(t('sessie.opnieuwLaden')), 'opnieuw laden')
    expect(reload).toHaveBeenCalledTimes(2)
  })
})

describe('mislukt "Alles wissen" in personal', () => {
  it('PlanScreen komt niet terug en de melding staat er één keer, met "Opnieuw laden"', async () => {
    wis.ok = false
    const reload = vi.fn()
    const navigate = vi.fn()
    await render('personal', { store: createMemoryConnector(), files: createFileConnector({ window: safariWindow().window }), navigate, reload })
    await newPlan()
    await click(button(t('info.openen')), 'technisch overzicht')
    await click(button(t('info.allesWissen')), 'alles wissen')
    await vi.waitFor(() => expect(inDialog(t('info.allesWissen'))).toBeTruthy())
    await click(inDialog(t('info.allesWissen')), 'bevestigen')
    await vi.waitFor(() => expect(eindRegio()?.textContent).toBe(t('info.allesWissenMislukt')))
    await settle()
    expect(host.querySelector('#plan-titel')).toBeNull()
    expect(button(t('app.nieuwPlan'))).toBeUndefined()
    expect(document.body.textContent!.split(t('info.allesWissenMislukt')).length - 1).toBe(1)
    expect(navigate).not.toHaveBeenCalled()
    await click(button(t('sessie.opnieuwLaden')), 'opnieuw laden')
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('de melding "Alles wordt gewist…"', () => {
  it('de live-regio staat al leeg in de DOM; daarna krijgt dezelfde regio de tekst en de focus', async () => {
    await render('shared', { files: createFileConnector({ window: safariWindow().window }), navigate: vi.fn(), openChannel: () => undefined })
    await newPlan()
    const regio = eindRegio()
    expect(regio).not.toBeNull()
    expect(regio!.textContent).toBe('')
    await afmelden()
    expect(eindRegio()).toBe(regio)
    expect(regio!.textContent).toBe(t('sessie.bezig'))
    expect(document.activeElement).toBe(regio)
  })
})
