import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { NoticeProvider } from './Notice'
import { useNotice } from './useNotice'
import { useConfirm } from './useConfirm'
import { t } from '../i18n'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

type Confirm = ReturnType<typeof useConfirm>
let setVersion: (v: number) => void = () => {}
function mount(undo: () => void): Confirm {
  let confirm: Confirm | undefined
  function Grab() {
    const notice = useNotice()
    const [version, sv] = useState(0)
    setVersion = sv
    const c = useConfirm(notice, undo, version)
    useEffect(() => { confirm = c }, [c])
    return null
  }
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<NoticeProvider><Grab /></NoticeProvider>))
  return confirm!
}
const notices = () => [...host!.querySelectorAll('.notice')] as HTMLElement[]

describe('useConfirm', () => {
  it('toont bij verwijderen de actie Ongedaan maken: die herstelt en sluit de melding', () => {
    const undo = vi.fn()
    const confirm = mount(undo)
    act(() => confirm('Punt verwijderd', { undo: true }))
    const btn = [...host!.querySelectorAll<HTMLButtonElement>('.notice button')].find((b) => b.textContent === t('app.ongedaanMaken'))!
    expect(btn).toBeTruthy()
    act(() => btn.click())
    expect(undo).toHaveBeenCalledTimes(1)
    expect(notices()).toHaveLength(0)
  })

  it('geeft geen undo-actie bij een gewone bevestiging', () => {
    const confirm = mount(() => {})
    act(() => confirm('Bewaard'))
    expect(host!.querySelectorAll('.notice button').length).toBe(1) // alleen sluiten
  })

  it('plaatst een herhaalde bevestiging als nieuw element in de live region, en houdt er één over', () => {
    const confirm = mount(() => {})
    act(() => confirm('Bewaard als bestand'))
    const first = notices()[0]
    act(() => confirm('Bewaard als bestand'))
    expect(notices()).toHaveLength(1)
    expect(notices()[0]).not.toBe(first)
    expect(first.isConnected).toBe(false)
  })

  it('sluit de undo-melding zodra het plan verder wijzigt', () => {
    const confirm = mount(() => {})
    act(() => { setVersion(1); confirm('Punt verwijderd', { undo: true }) })
    expect(notices()).toHaveLength(1)
    act(() => setVersion(2))
    expect(notices()).toHaveLength(0)
  })

  it('laat een informerende bevestiging vanzelf verdwijnen bij de volgende wijziging van het plan, zonder timer', () => {
    vi.useFakeTimers()
    try {
      const confirm = mount(() => {})
      act(() => confirm('Bewaard als bestand'))
      expect(notices()).toHaveLength(1)
      act(() => { vi.advanceTimersByTime(10 * 60_000) })
      expect(notices()).toHaveLength(1) // geen timer (WCAG 2.2.1)
      act(() => setVersion(1))
      expect(notices()).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('houdt een informerende bevestiging als het plan niet wijzigt, ook niet bij een andere render', () => {
    const confirm = mount(() => {})
    act(() => confirm('Bewaard'))
    act(() => setVersion(0))
    expect(notices()).toHaveLength(1)
  })

  it('telt een wijziging in dezelfde batch als de bevestiging niet mee', () => {
    const confirm = mount(() => {})
    act(() => { setVersion(1); confirm('Bewaard') })
    expect(notices()).toHaveLength(1)
    act(() => setVersion(2))
    expect(notices()).toHaveLength(0)
  })

  it('zet de focus uit de vorige bevestiging op een zinvolle plek (niet op <body>) bij een nieuwe bevestiging', async () => {
    const confirm = mount(() => {})
    const knop = document.createElement('button')
    host!.append(knop)
    act(() => knop.focus())
    act(() => confirm('Eerste'))
    const sluit = host!.querySelector<HTMLButtonElement>('.notice button')!
    act(() => sluit.focus())
    expect(document.activeElement).toBe(sluit)
    act(() => confirm('Tweede'))
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))))
    expect(document.activeElement).not.toBe(document.body)
    expect(host!.contains(document.activeElement)).toBe(true)
    expect(host!.querySelector('.notice')!.textContent).toContain('Tweede')
  })
})
