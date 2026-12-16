// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NO_STORAGE, getLocalStorage, getSessionStorage } from './storage'

// #172: verhuisd uit Gezinsplan (usePlanStore.ts). In de modus `shared` bewaart NO_STORAGE niets.

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('storage', () => {
  it('NO_STORAGE bewaart niets en gooit niet', () => {
    NO_STORAGE.setItem('gezinsplan_page_size', 'A3')
    expect(NO_STORAGE.getItem('gezinsplan_page_size')).toBeNull()
    expect(() => NO_STORAGE.removeItem('x')).not.toThrow()
    expect(localStorage.length).toBe(0)
  })

  it('getLocalStorage geeft localStorage', () => {
    expect(getLocalStorage()).toBe(window.localStorage)
  })

  it('getLocalStorage geeft NO_STORAGE als de toegang gooit (geblokkeerde cookies)', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('geblokkeerd', 'SecurityError')
    })
    expect(getLocalStorage()).toBe(NO_STORAGE)
  })

  it('getSessionStorage geeft undefined als de toegang gooit', () => {
    expect(getSessionStorage()).toBe(window.sessionStorage)
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('geblokkeerd', 'SecurityError')
    })
    expect(getSessionStorage()).toBeUndefined()
  })
})
