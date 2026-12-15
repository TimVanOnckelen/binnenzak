import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { InfoDialog } from './InfoDialog'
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
