// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markFlag, takeFlag } from './sessionFlag'

// #172: verhuisd uit Gezinsplan (keyring.ts, PASSKEY_OFF_FLAG). Alleen sessionStorage, waarde `1`.

const KEY = 'binnenzak_test_vlag'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
  localStorage.clear()
})

describe('sessionFlag', () => {
  it('markFlag zet de waarde 1 in sessionStorage, en niets in localStorage', () => {
    markFlag(KEY)
    expect(sessionStorage.getItem(KEY)).toBe('1')
    expect(sessionStorage.length).toBe(1)
    expect(localStorage.length).toBe(0)
  })

  it('takeFlag leest en wist in één keer', () => {
    expect(takeFlag(KEY)).toBe(false)
    markFlag(KEY)
    expect(takeFlag(KEY)).toBe(true)
    expect(sessionStorage.getItem(KEY)).toBeNull()
    expect(takeFlag(KEY)).toBe(false)
  })

  it('elke aanwezige waarde telt', () => {
    sessionStorage.setItem(KEY, '')
    expect(takeFlag(KEY)).toBe(true)
  })

  it('een geblokkeerde opslag gooit niet', () => {
    const blocked = {
      getItem: () => {
        throw new DOMException('x', 'SecurityError')
      },
      setItem: () => {
        throw new DOMException('x', 'SecurityError')
      },
      removeItem: () => {
        throw new DOMException('x', 'SecurityError')
      },
    }
    expect(() => markFlag(KEY, blocked)).not.toThrow()
    expect(takeFlag(KEY, blocked)).toBe(false)
  })
})
