import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it } from 'vitest'
import { LICENSE_SHARED_KEY, RECENT_DATABASE } from '@binnenzak/core'
import { createModeSource, escalateShell, readShellPolicy, shellWipeDeps } from './policy'

// #106: de shell volgt exact de regel van Gezinsplan (ADR-0007), via core.
describe('readShellPolicy', () => {
  it('zonder config: personal; met een gedeelde config: shared', () => {
    expect(readShellPolicy(null, false).mode).toBe('personal')
    expect(readShellPolicy({ deviceMode: 'shared', idleTimeoutMinutes: 15 }, false).mode).toBe('shared')
  })

  it('de build van deze repo heeft geen config.json: personal', () => {
    expect(readShellPolicy().mode).toBe('personal')
  })

  it('een kapotte waarde of een markering van de licentie: shared (fail closed)', () => {
    expect(readShellPolicy({ deviceMode: 'gedeeld' }, false).mode).toBe('shared')
    expect(readShellPolicy(null, true).mode).toBe('shared')
  })
})

describe('shellWipeDeps', () => {
  it('kent de databases van elke app en de recente lijst; sessionStorage alleen op vraag', () => {
    const zonder = shellWipeDeps(false)
    expect(zonder.knownDatabases).toEqual(expect.arrayContaining(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', RECENT_DATABASE]))
    expect(zonder.sessionStorage).toBeUndefined()
    expect(zonder.localStorage).toBeTypeOf('function')
    expect(shellWipeDeps(true).sessionStorage).toBeTypeOf('function')
  })

  it('geeft navigator.serviceWorker mee, zodat wissen ook de worker opheft (#108, shell.md §7.4)', () => {
    const nep = { getRegistrations: async () => [] }
    Object.defineProperty(navigator, 'serviceWorker', { value: nep, configurable: true })
    try {
      expect(shellWipeDeps(false).serviceWorker).toBe(nep)
      expect(shellWipeDeps(true).serviceWorker).toBe(nep)
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker')
    }
  })
})

describe('createModeSource', () => {
  it('kan alleen strenger worden: van personal naar shared, nooit terug', () => {
    const source = createModeSource('personal')
    const seen: string[] = []
    const off = source.subscribe(() => seen.push(source.get()))
    expect(source.get()).toBe('personal')
    source.toShared()
    source.toShared()
    expect(source.get()).toBe('shared')
    // Eén melding: de tweede toShared verandert niets.
    expect(seen).toEqual(['shared'])
    off()
  })

  it('een onverwachte beginwaarde telt als shared (fail closed)', () => {
    expect(createModeSource('gedeeld' as never).get()).toBe('shared')
    expect(createModeSource('shared').get()).toBe('shared')
  })
})

describe('escalateShell', () => {
  afterEach(() => {
    sessionStorage.clear()
    localStorage.clear()
  })

  it('markeert het tabblad als shared, wist localStorage en IndexedDB, maar niet sessionStorage', async () => {
    const factory = new IDBFactory()
    await new Promise<void>((resolve) => {
      const req = factory.open(RECENT_DATABASE)
      req.onsuccess = () => {
        req.result.close()
        resolve()
      }
    })
    localStorage.setItem('binnenzak_thema', 'donker')
    sessionStorage.setItem('iets', 'blijft')
    const result = await escalateShell({ ...shellWipeDeps(false), indexedDB: factory, caches: undefined })
    expect(result.ok).toBe(true)
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBe('1')
    expect(sessionStorage.getItem('iets')).toBe('blijft')
    expect(localStorage.length).toBe(0)
    expect(await factory.databases()).toEqual([])
    // Na herladen leest de shell shared (fail closed).
    expect(readShellPolicy(null).mode).toBe('shared')
  })
})
