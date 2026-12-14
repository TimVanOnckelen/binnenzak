import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { NoticeProvider } from './Notice'
import { useNotice, type NoticeApi } from './useNotice'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

function Grab({ onApi }: { onApi: (api: NoticeApi) => void }) {
  const api = useNotice()
  useEffect(() => { onApi(api) }, [onApi, api])
  return null
}

function mount(): NoticeApi {
  let api: NoticeApi | undefined
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<NoticeProvider><Grab onApi={(a) => { api = a }} /></NoticeProvider>))
  return api!
}

const notices = () => [...host!.querySelectorAll('.notice')] as HTMLElement[]
const key = (el: Element, k: string) =>
  act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })) })

describe('Notice', () => {
  it('gebruikt role="status" voor info en waarschuwing en role="alert" voor een fout', () => {
    const api = mount()
    act(() => {
      api.notify({ tone: 'info', text: 'Info' })
      api.notify({ tone: 'warning', text: 'Let op' })
      api.notify({ tone: 'error', text: 'Mislukt' })
    })
    expect(notices().map((n) => n.getAttribute('role'))).toEqual(['status', 'status', 'alert'])
    expect(notices().map((n) => n.textContent)).toEqual([
      expect.stringContaining('Info'),
      expect.stringContaining('Let op'),
      expect.stringContaining('Mislukt'),
    ])
  })

  it('vervangt een melding met hetzelfde id in plaats van ze te stapelen', () => {
    const api = mount()
    act(() => api.notify({ id: 'grootte', tone: 'warning', text: 'Bijna vol' }))
    act(() => api.notify({ id: 'grootte', tone: 'error', text: 'Vol' }))
    expect(notices()).toHaveLength(1)
    expect(notices()[0].textContent).toContain('Vol')
    expect(notices()[0].getAttribute('role')).toBe('alert')
  })

  it('sluit via dismiss(id)', () => {
    const api = mount()
    act(() => api.notify({ id: 'x', tone: 'info', text: 'Weg' }))
    act(() => api.dismiss('x'))
    expect(notices()).toHaveLength(0)
  })

  it('heeft een echte sluitknop met een toegankelijke naam (Enter en Spatie werken native)', () => {
    const api = mount()
    act(() => api.notify({ tone: 'info', text: 'Hallo' }))
    const btn = notices()[0].querySelector('button')!
    expect(btn.getAttribute('type')).toBe('button')
    expect(btn.getAttribute('aria-label')).toBe('Melding sluiten')
    act(() => btn.click())
    expect(notices()).toHaveLength(0)
  })

  it('sluit met Escape op de sluitknop', () => {
    const api = mount()
    act(() => api.notify({ tone: 'error', text: 'Fout' }))
    key(notices()[0].querySelector('button')!, 'Escape')
    expect(notices()).toHaveLength(0)
  })

  it('verdwijnt niet vanzelf: een melding over verwijderde inhoud mag niet onopgemerkt blijven', async () => {
    const api = mount()
    act(() => api.notify({ tone: 'warning', text: 'Blijft' }))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(notices()).toHaveLength(1)
  })

  it('toont hoogstens enkele meldingen tegelijk', () => {
    const api = mount()
    act(() => {
      for (let i = 0; i < 10; i++) api.notify({ tone: 'info', text: `m${i}` })
    })
    expect(notices().length).toBeLessThanOrEqual(3)
    expect(notices().at(-1)!.textContent).toContain('m9')
  })

  it('weigert te werken buiten een NoticeProvider', () => {
    const Bad = () => {
      useNotice()
      return null
    }
    host = document.createElement('div')
    root = createRoot(host)
    const orig = console.error
    console.error = () => {}
    try {
      expect(() => act(() => root!.render(<Bad />))).toThrow()
    } finally {
      console.error = orig
    }
  })
})
