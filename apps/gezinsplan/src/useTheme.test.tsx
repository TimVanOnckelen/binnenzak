import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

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
  return { result }
}
import { useTheme } from './useTheme'

describe('useTheme (#81)', () => {
  afterEach(() => document.documentElement.removeAttribute('data-theme'))

  it('start bij het toestel en doorloopt licht, donker, toestel via data-theme', () => {
    const { result } = renderHook(() => useTheme())
    expect(result.current[0]).toBe('system')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    act(() => result.current[1]())
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    act(() => result.current[1]())
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    act(() => result.current[1]())
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('bewaart niets in localStorage', () => {
    const { result } = renderHook(() => useTheme())
    act(() => result.current[1]())
    expect(window.localStorage.length).toBe(0)
  })
})
