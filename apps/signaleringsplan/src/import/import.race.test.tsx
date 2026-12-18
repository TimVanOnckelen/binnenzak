import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { DevicePolicy } from '@binnenzak/core'
import { createFileConnector, createMemoryConnector } from '@binnenzak/connectors'
import { t } from '../i18n'
import { chromeWindow } from '../test/fakeFiles'
import type { Blok } from './voorstel'

/*
 * #193, na de review: overlappende leesacties (het laatst gekozen bestand wint) en een
 * maakVoorstel dat gooit (alleen een vaste melding, niets in de console, geen unhandled rejection).
 */

const mocks = vi.hoisted(() => ({
  lees: [] as Array<{ resolve: (b: Blok[]) => void; reject: (e: unknown) => void }>,
  maak: undefined as undefined | ((b: Blok[]) => unknown),
}))

vi.mock('./docx', async (orig) => {
  const echt = await orig<typeof import('./docx')>()
  return {
    ...echt,
    leesDocx: () => new Promise<Blok[]>((resolve, reject) => void mocks.lees.push({ resolve, reject })),
  }
})
vi.mock('./voorstel', async (orig) => {
  const echt = await orig<typeof import('./voorstel')>()
  return { ...echt, maakVoorstel: (b: Blok[]) => (mocks.maak ? mocks.maak(b) : echt.maakVoorstel(b)) }
})

const { default: App } = await import('../App')

let root: Root | undefined
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
beforeEach(() => {
  document.documentElement.lang = 'nl-BE'
  mocks.lees.length = 0
  mocks.maak = undefined
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  host.remove()
  vi.restoreAllMocks()
  localStorage.clear()
})

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const blok = (tekst: string): Blok[] => [{ soort: 'regel', regel: { tekst: `Rood: ${tekst}`, kop: true } }]

async function render() {
  const policy: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }
  root = createRoot(host)
  await act(async () =>
    root!.render(<App policy={policy} services={{ store: createMemoryConnector(), files: createFileConnector({ window: chromeWindow().window }), indexedDB: null }} />),
  )
  await vi.waitFor(() => expect(button(t('app.nieuwPlan'))).toBeTruthy())
}

async function kies() {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(3)], 'x.docx')], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('import: overlappende leesacties', () => {
  it('een oud voorstel of een oude fout overschrijft het laatst gekozen bestand niet', async () => {
    await render()
    await kies()
    await kies()
    expect(mocks.lees).toHaveLength(2)
    await act(async () => mocks.lees[1].resolve(blok('tweede-bestand')))
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull())
    // Het eerste bestand faalt of komt later binnen: het voorstel en de melding veranderen niet.
    await act(async () => mocks.lees[0].reject(new Error('geheime-inhoud')))
    expect(host.textContent).not.toContain(t('import.fout.onbekend'))
    expect(host.querySelector('dialog')).not.toBeNull()
    expect(host.querySelector('dialog')!.textContent).toContain('tweede-bestand')
  })

  it('een traag eerste bestand dat later slaagt vervangt het voorstel niet', async () => {
    await render()
    await kies()
    await kies()
    await act(async () => mocks.lees[1].resolve(blok('tweede-bestand')))
    await vi.waitFor(() => expect(host.querySelector('dialog')).not.toBeNull())
    await act(async () => mocks.lees[0].resolve(blok('eerste-bestand')))
    expect(host.querySelector('dialog')!.textContent).toContain('tweede-bestand')
    expect(host.querySelector('dialog')!.textContent).not.toContain('eerste-bestand')
  })
})

describe('import: een maakVoorstel dat gooit', () => {
  it('geeft een vaste melding, zonder inhoud in de console en zonder unhandled rejection', async () => {
    const onrejected = vi.fn()
    process.on('unhandledRejection', onrejected)
    const spies = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'log')].map((s) => s.mockImplementation(() => {}))
    mocks.maak = () => {
      throw new TypeError('geheime-inhoud-van-het-plan')
    }
    await render()
    await kies()
    await act(async () => mocks.lees[0].resolve(blok('x')))
    await vi.waitFor(() => expect(host.textContent).toContain(t('import.fout.onbekend')))
    await new Promise((r) => setTimeout(r, 20))
    process.off('unhandledRejection', onrejected)
    expect(onrejected).not.toHaveBeenCalled()
    expect(host.querySelector('dialog')).toBeNull()
    const geloggd = JSON.stringify(spies.flatMap((s) => s.mock.calls.map((c) => c.map(String))))
    expect(geloggd).not.toContain('geheime-inhoud')
    expect(geloggd).not.toContain('TypeError')
  })
})
