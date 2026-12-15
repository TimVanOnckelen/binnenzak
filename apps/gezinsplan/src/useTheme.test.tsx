import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Minimale renderHook: er is geen testing-library in dit project. */
function renderHook<R>(hook: () => R) {
  const result = { current: undefined as unknown as R }
  const root = createRoot(document.createElement('div'))
  function Probe() {
    result.current = hook()
    return null
  }
  act(() => root.render(<Probe />))
  return { result, unmount: () => act(() => root.unmount()) }
}
import { useTheme } from './useTheme'

describe('useTheme (#81, #106)', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-theme')
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('start bij het toestel en doorloopt licht, donker, toestel via data-theme', () => {
    const { result } = renderHook(() => useTheme('personal'))
    expect(result.current[0]).toBe('system')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    act(() => result.current[1]())
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    act(() => result.current[1]())
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    act(() => result.current[1]())
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('bewaart in personal binnenzak_thema, gedeeld met de launcher, en leest het na herladen', () => {
    const first = renderHook(() => useTheme('personal'))
    act(() => first.result.current[1]())
    act(() => first.result.current[1]())
    expect(localStorage.getItem('binnenzak_thema')).toBe('donker')
    first.unmount()
    // De launcher bewaart dezelfde sleutel; Gezinsplan leest ze bij de start.
    localStorage.setItem('binnenzak_thema', 'licht')
    const second = renderHook(() => useTheme('personal'))
    expect(second.result.current[0]).toBe('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('een ongeldige waarde telt als niet gezet', () => {
    localStorage.setItem('binnenzak_thema', 'Sam Peeters')
    const { result } = renderHook(() => useTheme('personal'))
    expect(result.current[0]).toBe('system')
  })

  it('bewaart in shared niets, ook niet in localStorage of sessionStorage', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    localStorage.setItem('binnenzak_thema', 'donker')
    setItem.mockClear()
    const { result } = renderHook(() => useTheme('shared'))
    // Een restant van vroeger telt in shared niet.
    expect(result.current[0]).toBe('system')
    act(() => result.current[1]())
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(setItem).not.toHaveBeenCalled()
    expect(sessionStorage.length).toBe(0)
  })
})
