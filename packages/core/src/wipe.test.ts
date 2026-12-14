import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { wipeOrigin, type WipeDeps } from './wipe'

// #13, ADR-0007: in de modus `shared` blijft er niets achter. wipeOrigin leest niets uit wat
// het wist, en logt alleen stapnamen en foutnamen (ADR-0001).

const INHOUD = 'Sam Peeters'

function memoryStorage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial))
  return {
    map: m,
    clear: vi.fn(() => m.clear()),
    getItem: vi.fn((k: string) => m.get(k) ?? null),
  }
}

function fakeCaches(names: string[]) {
  const set = new Set(names)
  return {
    set,
    keys: vi.fn(async () => [...set]),
    delete: vi.fn(async (n: string) => set.delete(n)),
  }
}

async function makeDb(factory: IDBFactory, name: string, keepOpen = false) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('s').put(INHOUD, 'k')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  if (!keepOpen) db.close()
  return db
}

const names = async (factory: IDBFactory) => (await factory.databases()).map((d) => d.name).sort()

afterEach(() => vi.restoreAllMocks())

describe('wipeOrigin (#13)', () => {
  it('wist alle IndexedDB-databases, localStorage, sessionStorage en Cache Storage', async () => {
    const indexedDB = new IDBFactory()
    await makeDb(indexedDB, 'binnenzak-gezinsplan')
    await makeDb(indexedDB, 'iets-anders')
    const local = memoryStorage({ gezinsplan_page_size: 'A3', gezinsplan_autosave: INHOUD })
    const session = memoryStorage({ msal: 'token' })
    const caches = fakeCaches(['app-shell', 'gegevens'])
    const result = await wipeOrigin({
      indexedDB,
      knownDatabases: ['binnenzak-gezinsplan'],
      localStorage: () => local,
      sessionStorage: () => session,
      caches,
    })
    expect(result).toEqual({ ok: true, failed: [] })
    expect(await names(indexedDB)).toEqual([])
    expect(local.map.size).toBe(0)
    expect(session.map.size).toBe(0)
    expect(caches.set.size).toBe(0)
    // Wissen zonder te lezen: geen enkele getItem.
    expect(local.getItem).not.toHaveBeenCalled()
  })

  it('raakt een opslag die niet meegegeven is niet aan (sessionStorage blijft bij de start)', async () => {
    const session = memoryStorage({ msal: 'token' })
    await wipeOrigin({ indexedDB: new IDBFactory(), knownDatabases: [], localStorage: () => memoryStorage() })
    expect(session.clear).not.toHaveBeenCalled()
  })

  it('valt terug op de lijst met bekende namen als indexedDB.databases() ontbreekt', async () => {
    const factory = new IDBFactory()
    await makeDb(factory, 'binnenzak-gezinsplan')
    const zonderLijst = { deleteDatabase: factory.deleteDatabase.bind(factory) }
    const result = await wipeOrigin({ indexedDB: zonderLijst, knownDatabases: ['binnenzak-gezinsplan'] })
    expect(result.ok).toBe(true)
    expect(await names(factory)).toEqual([])
  })

  it('valt terug op de bekende namen als databases() faalt, en meldt die stap', async () => {
    const factory = new IDBFactory()
    await makeDb(factory, 'binnenzak-gezinsplan')
    const kapot = {
      deleteDatabase: factory.deleteDatabase.bind(factory),
      databases: () => Promise.reject(new DOMException(INHOUD, 'UnknownError')),
    }
    const log = vi.fn()
    const result = await wipeOrigin({ indexedDB: kapot, knownDatabases: ['binnenzak-gezinsplan'], log })
    expect(await names(factory)).toEqual([])
    expect(result.failed).toEqual(['indexeddb-lijst'])
    expect(log).toHaveBeenCalledWith('indexeddb-lijst', 'UnknownError')
  })

  it('een geblokkeerde database levert de stapnaam op, en de andere stappen gaan door', async () => {
    const factory = new IDBFactory()
    // Een ander tabblad houdt een verbinding open en reageert niet op versionchange.
    await makeDb(factory, 'binnenzak-gezinsplan', true)
    await makeDb(factory, 'vrij')
    const local = memoryStorage({ a: INHOUD })
    const caches = fakeCaches(['x'])
    const log = vi.fn()
    const result = await wipeOrigin({ indexedDB: factory, knownDatabases: [], localStorage: () => local, caches, log, blockedTimeoutMs: 50 })
    expect(result.ok).toBe(false)
    expect(result.failed).toEqual(['indexeddb'])
    expect(log).toHaveBeenCalledWith('indexeddb', 'Blocked')
    expect(local.map.size).toBe(0)
    expect(caches.set.size).toBe(0)
    expect(await names(factory)).toEqual(['binnenzak-gezinsplan'])
  })

  it('een opslag die zelf gooit bij het opvragen (geblokkeerde cookies) is een mislukte stap, geen crash', async () => {
    const result = await wipeOrigin({
      indexedDB: new IDBFactory(),
      knownDatabases: [],
      localStorage: () => {
        throw new DOMException('geblokkeerd', 'SecurityError')
      },
    })
    expect(result).toEqual({ ok: false, failed: ['localstorage'] })
  })

  it('een falende Cache Storage is een mislukte stap', async () => {
    const result = await wipeOrigin({
      knownDatabases: [],
      caches: { keys: () => Promise.reject(new TypeError(INHOUD)), delete: async () => true },
    })
    expect(result.failed).toEqual(['cache-storage'])
  })

  it('zonder indexedDB of caches (oude browser): niets te doen, geen fout', async () => {
    expect(await wipeOrigin({ knownDatabases: ['x'] })).toEqual({ ok: true, failed: [] })
  })

  it('zet geen inhoud, databasenaam of foutboodschap in de console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    const factory = new IDBFactory()
    await makeDb(factory, `db-${INHOUD}`, true)
    const deps: WipeDeps = {
      indexedDB: factory,
      knownDatabases: [],
      localStorage: () => {
        throw Object.assign(new Error(INHOUD), { name: `Fout ${INHOUD}` })
      },
      caches: { keys: () => Promise.reject(new TypeError(INHOUD)), delete: async () => true },
      blockedTimeoutMs: 20,
    }
    const result = await wipeOrigin(deps)
    expect(result.failed.sort()).toEqual(['cache-storage', 'indexeddb', 'localstorage'])
    const alles = spies.flatMap((s) => s.mock.calls.flat().map(String)).join('\n')
    expect(alles).not.toContain('Sam')
    expect(alles).not.toContain('Peeters')
    expect(alles).toContain('indexeddb')
    // Een eigen `name` met spaties valt buiten de allowlist.
    expect(alles).toContain('onbekende fout')
  })
})
