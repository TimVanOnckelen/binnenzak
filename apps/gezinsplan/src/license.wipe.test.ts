import { afterEach, describe, expect, it } from 'vitest'
import { LICENSE_TOKEN_KEY, createLicenseCache } from '@binnenzak/license'

describe('licentiecache na "Alles wissen" (#19)', () => {
  afterEach(() => window.localStorage.clear())
  it('clear + toMemoryOnly: een latere write komt niet meer in localStorage', () => {
    const cache = createLicenseCache(window.localStorage)
    cache.write('a.b.c')
    expect(window.localStorage.getItem(LICENSE_TOKEN_KEY)).toBe('a.b.c')
    cache.clear()
    cache.toMemoryOnly()
    cache.write('d.e.f')
    expect(window.localStorage.getItem(LICENSE_TOKEN_KEY)).toBeNull()
    expect(cache.read()).toBe('d.e.f')
  })
})
