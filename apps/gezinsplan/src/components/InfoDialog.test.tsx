import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { InfoDialog } from './InfoDialog'
import { gezinsplanStorage } from './infoStorage'
import { IDB_DATABASES, LOCAL_STORAGE_KEYS } from '../usePlanStore'
import { NoticeProvider, NoticeSlot } from './Notice'
import { useNotice, type NoticeApi } from './useNotice'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom kent <dialog>.showModal/close niet.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
})

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

describe('InfoDialog', () => {
  it.each(['privacy', 'cookies'] as const)('toont de datum van de %sverklaring als 14/12/2026', (tab) => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<InfoDialog tab={tab} onTab={() => {}} onClose={() => {}} onWipe={() => {}} />))
    expect(host.textContent).toContain('14/12/2026')
    expect(host.textContent).not.toContain('december 2026')
  })

  it('toont meldingen binnen het open venster en zet ze daarna terug op de pagina', () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    let api: NoticeApi | undefined
    const Grab = () => {
      api = useNotice()
      return null
    }
    const render = (tab: 'privacy' | null) =>
      act(() =>
        root!.render(
          <NoticeProvider>
            <Grab />
            <NoticeSlot />
            <InfoDialog tab={tab} onTab={() => {}} onClose={() => {}} onWipe={() => {}} />
          </NoticeProvider>,
        ),
      )
    render('privacy')
    act(() => api!.notify({ tone: 'error', text: 'Mislukt' }))
    const dialog = host.querySelector('dialog')!
    // De melding staat in het modale venster, niet erbuiten (daar is ze inert).
    expect(dialog.querySelector('.notice')?.textContent).toContain('Mislukt')
    expect(dialog.querySelector('[role="alert"]')).not.toBeNull()
    render(null)
    expect(host.querySelector('dialog')!.querySelector('.notice')).toBeNull()
    expect(host.querySelector('.notice')?.textContent).toContain('Mislukt')
  })
})

describe('gezinsplanStorage (cookieverklaring)', () => {
  it('geeft elke sleutel en database van de app een rij met doel en bewaartermijn', () => {
    const { databases, localKeys } = gezinsplanStorage()
    expect(databases.map((e) => e.name)).toEqual([...IDB_DATABASES])
    expect(localKeys.map((e) => e.name)).toEqual([...LOCAL_STORAGE_KEYS])
    for (const e of [...databases, ...localKeys]) {
      expect(e.purpose, e.name).toBeTruthy()
      expect(e.duration, e.name).toBeTruthy()
    }
  })

  it('weigert een naam zonder doel in plaats van een lege of verkeerde rij te tonen', () => {
    expect(() => gezinsplanStorage(IDB_DATABASES, [...LOCAL_STORAGE_KEYS, 'nieuwe_sleutel'])).toThrow(/nieuwe_sleutel/)
    expect(() => gezinsplanStorage([...IDB_DATABASES, 'nieuwe-db'], LOCAL_STORAGE_KEYS)).toThrow(/nieuwe-db/)
  })

  it('toont in de cookieverklaring elke sleutel, ook voorbij index 4', () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const storage = gezinsplanStorage()
    const extra = { name: 'extra_sleutel', purpose: 'Een extra doel', duration: 'Een extra termijn' }
    act(() =>
      root!.render(
        <InfoDialog tab="cookies" onTab={() => {}} onClose={() => {}} onWipe={() => {}} storage={{ ...storage, localKeys: [...storage.localKeys, extra, extra, extra] }} />,
      ),
    )
    for (const e of [...storage.databases, ...storage.localKeys, extra]) expect(host.textContent).toContain(e.name)
    expect(host.textContent).toContain('Een extra doel')
  })

  it('geeft het scrollgebied van de cookietabel een rol en een naam (WCAG 4.1.2)', () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<InfoDialog tab="cookies" onTab={() => {}} onClose={() => {}} onWipe={() => {}} />))
    const gebied = host.querySelector<HTMLElement>('.table-wrap')
    expect(gebied).not.toBeNull()
    expect(gebied!.tabIndex).toBe(0)
    expect(gebied!.getAttribute('role')).toBe('region')
    expect(gebied!.getAttribute('aria-label')).toBe('Wat op dit toestel staat')
  })
})
