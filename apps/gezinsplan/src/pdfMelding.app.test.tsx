import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { t } from './i18n'

// #28, WCAG 4.1.3: de PDF-export meldt het resultaat in de live-regio's van de meldingen.

vi.mock('html-to-image', () => ({ toSvg: vi.fn(async () => ''), toPng: vi.fn(async () => '') }))

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = () => {}
  HTMLAnchorElement.prototype.click = () => {}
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

async function open() {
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
  await vi.waitFor(() => expect(host!.querySelector('.editor-pane, .start')).not.toBeNull())
  await vi.waitFor(() => expect(host!.querySelector('.loading')).toBeNull())
  const nieuw = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === t('start.nieuw'))
  if (nieuw) await act(async () => nieuw.click())
  await vi.waitFor(() => expect(host!.querySelector('.editor-pane')).not.toBeNull())
  await vi.waitFor(() => expect(host!.querySelector('.editor-pane .loading')).toBeNull())
}

const byText = (selector: string, text: string) => [...host!.querySelectorAll(selector)].find((b) => b.textContent?.trim() === text)
async function exportPdf() {
  await act(async () => (byText('button', t('app.bestand')) as HTMLElement).click())
  await act(async () => (byText('[role="menuitem"]', t('app.exporterenAlsPdf')) as HTMLElement).click())
}
const polite = () => host!.querySelector('[role="status"]')?.textContent ?? ''
const assertive = () => host!.querySelector('[role="alert"]')?.textContent ?? ''

describe('PDF-export: statusmelding (WCAG 4.1.3)', () => {
  it('meldt "De PDF is klaar." in de beleefde live-regio', async () => {
    Range.prototype.getClientRects = () => [{ left: 5, top: 5, width: 40, height: 14 }] as unknown as DOMRectList
    await open()
    await exportPdf()
    await vi.waitFor(() => expect(polite()).toContain(t('pdf.klaar')))
    expect(assertive()).not.toContain(t('pdf.mislukt'))
  })

  it('meldt "De PDF kon niet gemaakt worden." in de assertieve live-regio als het maken mislukt', async () => {
    Range.prototype.getClientRects = () => {
      throw new Error('kapot')
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await open()
    await exportPdf()
    await vi.waitFor(() => expect(assertive()).toContain(t('pdf.mislukt')))
    expect(polite()).not.toContain(t('pdf.klaar'))
  })
})
