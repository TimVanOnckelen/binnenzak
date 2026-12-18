// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { StrictMode, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { LicenseCache, StorageLike } from '@binnenzak/license'

/*
 * #187, na de review: de licentiecache volgt `binnenzak:gewist` met één luisteraar per pagina en
 * met een opruimfunctie (ADR-0001, ADR-0007). Geen netwerk: fetchLicenseToken is gemockt. Elke
 * test laadt de module opnieuw, want de vlag "gewist in dit tabblad" geldt per pagina.
 */

const caches: { storage: StorageLike | null; cache: LicenseCache }[] = []

vi.mock('@binnenzak/license', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@binnenzak/license')>()
  return {
    ...orig,
    fetchLicenseToken: vi.fn(() => Promise.reject(new Error('geen netwerk in deze test'))),
    createLicenseCache: (storage: StorageLike | null) => {
      const cache = orig.createLicenseCache(storage)
      vi.spyOn(cache, 'clear')
      vi.spyOn(cache, 'toMemoryOnly')
      caches.push({ storage, cache })
      return cache
    },
  }
})

const KEY = 'binnenzak_license_token'
const EVENT = 'binnenzak:gewist'

async function load() {
  vi.resetModules()
  return import('./useOrganisationLicense')
}

const options = (mod: Awaited<ReturnType<typeof load>>) => ({
  app: 'testapp',
  getLocalStorage: () => localStorage,
  getSsoToken: async () => 'fictief',
  shared: false,
  _mod: mod,
})

/** De cache die de sessie gebruikt: de laatste die createAppLicenseSession maakte. */
const lastCache = () => caches[caches.length - 1]!

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
beforeEach(() => {
  caches.length = 0
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('createAppLicenseSession en binnenzak:gewist', () => {
  it('één luisteraar voor alle sessies, niet één per sessie', async () => {
    const add = vi.spyOn(window, 'addEventListener')
    const mod = await load()
    const { _mod, ...o } = options(mod)
    void _mod
    mod.createAppLicenseSession(o)
    mod.createAppLicenseSession(o)
    mod.createAppLicenseSession(o)
    expect(add.mock.calls.filter(([type]) => type === EVENT)).toHaveLength(1)
  })

  it('het event wist de bewaarde token en zet elke gevolgde cache op alleen-geheugen', async () => {
    const mod = await load()
    localStorage.setItem(KEY, 'fictieve.token.waarde')
    const { _mod, ...o } = options(mod)
    void _mod
    mod.createAppLicenseSession(o)
    const a = lastCache().cache
    mod.createAppLicenseSession(o)
    const b = lastCache().cache
    mod.announceWiped()
    for (const c of [a, b]) {
      expect(c.clear).toHaveBeenCalled()
      expect(c.toMemoryOnly).toHaveBeenCalled()
    }
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('watchWipe geeft een opruimfunctie: daarna raakt het event die cache niet meer', async () => {
    const mod = await load()
    const { _mod, ...o } = options(mod)
    void _mod
    const session = mod.createAppLicenseSession(o)
    const { cache } = lastCache()
    const stop = session.watchWipe()
    stop()
    window.dispatchEvent(new Event(EVENT))
    expect(cache.toMemoryOnly).not.toHaveBeenCalled()
  })

  it('een sessie die na het wissen start, bewaart alleen in het geheugen en ruimt restanten op', async () => {
    const mod = await load()
    const { _mod, ...o } = options(mod)
    void _mod
    mod.announceWiped()
    localStorage.setItem(KEY, 'restant.van.daarna')
    mod.createAppLicenseSession(o)
    expect(lastCache().storage).toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('zonder wissing blijft de persoonlijke modus localStorage gebruiken (ongewijzigd)', async () => {
    const mod = await load()
    const { _mod, ...o } = options(mod)
    void _mod
    mod.createAppLicenseSession(o)
    expect(lastCache().storage).toBe(localStorage)
  })
})

describe('useOrganisationLicense en binnenzak:gewist', () => {
  function Probe({ mod }: { mod: Awaited<ReturnType<typeof load>> }) {
    const { _mod, ...o } = options(mod)
    void _mod
    mod.useOrganisationLicense(o)
    return null
  }

  it('in StrictMode: de cache van de gebruikte sessie volgt het event nog na de dubbele effecten', async () => {
    const mod = await load()
    root = createRoot(document.createElement('div'))
    await act(async () =>
      root!.render(
        <StrictMode>
          <Probe mod={mod} />
        </StrictMode>,
      ),
    )
    // StrictMode maakt de begintoestand twee keer; React gebruikt de eerste.
    const used = caches[0]!.cache
    mod.announceWiped()
    expect(used.toMemoryOnly).toHaveBeenCalled()
  })

  it('na het afbreken laat de module de cache los', async () => {
    const mod = await load()
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<Probe mod={mod} />))
    const { cache } = caches[0]!
    act(() => root!.unmount())
    root = undefined
    mod.announceWiped()
    expect(cache.toMemoryOnly).not.toHaveBeenCalled()
  })
})
