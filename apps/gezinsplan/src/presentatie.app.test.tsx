import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { t } from './i18n'

// #35: de presentatie in de echte app. Waarom een app-test en niet alleen de component: de naam en de
// foto staan ook in de editor en het voorbeeld eronder. Die moeten tijdens het presenteren buiten
// bereik van Tab en schermlezer liggen (inert), anders klopt "standaard verborgen" alleen visueel.

vi.mock('html-to-image', () => ({ toSvg: vi.fn(async () => ''), toPng: vi.fn(async () => '') }))

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  vi.resetModules()
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host?.remove()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

async function render() {
  const { default: App } = await import('./App')
  const { DeviceSessionContext } = await import('./deviceMode')
  const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <DeviceSessionContext.Provider value={{ policy, startWipe: null, sessionEnded: false }}>
        <App />
      </DeviceSessionContext.Provider>,
    )
  })
}

const byText = (selector: string, text: string) => [...host!.querySelectorAll(selector)].find((b) => b.textContent?.trim() === text) as HTMLElement | undefined
const click = async (el: Element | undefined | null) => {
  expect(el).toBeTruthy()
  await act(async () => (el as HTMLElement).click())
}

async function toEditor() {
  await vi.waitFor(() => {
    expect(host!.querySelector('.editor-pane, .start')).not.toBeNull()
    expect(host!.querySelector('.loading')).toBeNull()
  })
  if (host!.querySelector('.start')) await click(byText('button', t('start.nieuw')))
  await vi.waitFor(() => expect(host!.querySelector('#member-name')).not.toBeNull())
}

async function typeName(name: string) {
  const input = host!.querySelector<HTMLInputElement>('#member-name')!
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setter.call(input, name)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Alles wat met Tab of een schermlezer bereikbaar is: niet in een inerte voorouder, niet in een gesloten dialoog. */
const bereikbaar = (el: Element) => !el.closest('[inert]') && !el.closest('dialog:not([open])')

describe('presentatiemodus in de app (#35)', () => {
  it('maakt de app eronder inert en onzichtbaar, zodat naam en foto niet bereikbaar zijn; stoppen herstelt alles', async () => {
    await render()
    await toEditor()
    await typeName('Geheime Sam')
    expect(host!.querySelector<HTMLInputElement>('#member-name')!.value).toBe('Geheime Sam')

    const start = byText('button', t('presentatie.start'))!
    start.focus()
    await click(start)
    const dialog = host!.querySelector<HTMLElement>('.presentatie')!
    expect(dialog).not.toBeNull()

    const app = host!.querySelector<HTMLElement>('.app')!
    expect(app.hasAttribute('inert')).toBe(true)
    expect(app.classList.contains('app-presenteert')).toBe(true)
    // De presentatie zelf staat niet onder de inerte app, anders was ze zelf onbedienbaar.
    expect(app.contains(dialog)).toBe(false)
    expect(bereikbaar(dialog)).toBe(true)

    // Het naamveld en elk element met de naam of een afbeelding buiten de presentatie: onbereikbaar.
    expect(bereikbaar(host!.querySelector('#member-name')!)).toBe(false)
    const metNaam = [...host!.querySelectorAll('*')].filter((el) => el.children.length === 0 && el.textContent?.includes('Geheime Sam'))
    expect(metNaam.length).toBeGreaterThan(0) // de naam staat in het voorbeeld
    for (const el of metNaam) expect(bereikbaar(el)).toBe(false)
    for (const img of host!.querySelectorAll('img')) expect(bereikbaar(img)).toBe(false)
    expect(dialog.textContent).not.toContain('Geheime Sam')

    // Geen enkel focusbaar element buiten de presentatie blijft bereikbaar.
    const focusbaar = [...host!.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    expect(focusbaar.filter((el) => !dialog.contains(el) && bereikbaar(el))).toEqual([])

    await click(byText('.presentatie button', t('presentatie.stoppen')))
    expect(host!.querySelector('.presentatie')).toBeNull()
    expect(app.hasAttribute('inert')).toBe(false)
    expect(app.classList.contains('app-presenteert')).toBe(false)
    // De focus gaat terug naar de knop waarmee de presentatie begon (WCAG 2.4.3).
    expect(document.activeElement).toBe(byText('button', t('presentatie.start')))
  })

  it('laat de inactiviteitswaarschuwing buiten de inerte app, zodat ze tijdens het presenteren bedienbaar blijft', async () => {
    await render()
    await toEditor()
    await click(byText('button', t('presentatie.start')))
    const waarschuwing = host!.querySelector('dialog.idle-warning')!
    expect(waarschuwing).not.toBeNull()
    expect(waarschuwing.closest('[inert]')).toBeNull()
  })
})
