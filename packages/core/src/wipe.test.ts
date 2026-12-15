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

// #108, ADR-0017, shell.md §2.5 en §7.4: wissen heft ook elke registratie van de service worker op,
// zodat in `shared` geen worker de cache na het wissen opnieuw vult.
describe('wipeOrigin: stap service-worker (#108)', () => {
  it('heft elke registratie op', async () => {
    const c = container(2)
    const regs = [...c.regs]
    const result = await wipeOrigin({ knownDatabases: [], serviceWorker: c })
    expect(result).toEqual({ ok: true, failed: [] })
    for (const r of regs) expect(r.unregister).toHaveBeenCalledTimes(1)
    expect(c.regs).toHaveLength(0)
  })

  it('zonder serviceWorker wordt de stap overgeslagen', async () => {
    expect(await wipeOrigin({ knownDatabases: [] })).toEqual({ ok: true, failed: [] })
  })

  /** Een nep-container: unregister() haalt de registratie echt weg, tenzij `blijft`. */
  function container(aantal: number, blijft = false) {
    const regs: { unregister: () => Promise<boolean> }[] = []
    for (let i = 0; i < aantal; i++) {
      const r = {
        unregister: vi.fn(async () => {
          if (blijft) return false
          regs.splice(regs.indexOf(r), 1)
          return true
        }),
      }
      regs.push(r)
    }
    return { regs, getRegistrations: async () => [...regs] }
  }

  it('telt als mislukt als er na het opheffen nog een registratie is', async () => {
    const log = vi.fn()
    const result = await wipeOrigin({ knownDatabases: [], log, serviceWorker: container(2, true) })
    expect(result).toEqual({ ok: false, failed: ['service-worker'] })
    expect(log).toHaveBeenCalledWith('service-worker', 'UnregisterFailed')
  })

  it('unregister() die false geeft omdat een ander tabblad hem al ophief, is geen fout', async () => {
    const c = container(1)
    const result = await wipeOrigin({
      knownDatabases: [],
      serviceWorker: {
        getRegistrations: async () => {
          const lijst = await c.getRegistrations()
          // Het andere tabblad is ons voor: de registratie is weg voordat wij unregister aanroepen.
          return lijst.map((r) => ({ unregister: async () => (await r.unregister(), false) }))
        },
      },
    })
    expect(result).toEqual({ ok: true, failed: [] })
    expect(c.regs).toHaveLength(0)
  })

  it('een fout logt alleen de stapnaam en een veilige foutnaam', async () => {
    const log = vi.fn()
    const fout = Object.assign(new Error(INHOUD), { name: 'InvalidStateError' })
    const result = await wipeOrigin({ knownDatabases: [], log, serviceWorker: { getRegistrations: async () => Promise.reject(fout) } })
    expect(result.failed).toEqual(['service-worker'])
    expect(log).toHaveBeenCalledWith('service-worker', 'InvalidStateError')
    expect(JSON.stringify(log.mock.calls)).not.toContain(INHOUD)
  })

  // Review #108: een registratie die nog loopt (register() nog niet afgerond) ziet getRegistrations()
  // soms niet. Het wissen wacht er dus eerst op, en wist Cache Storage pas na het opheffen, zodat een
  // installatie die nog liep de cache niet opnieuw vult na de stap cache-storage.
  it('wacht op een lopende registratie vóór het opheffen, en wist de cache pas daarna', async () => {
    const volgorde: string[] = []
    let klaar!: () => void
    const lopend = new Promise<void>((r) => (klaar = r))
    const c = container(0)
    const caches = fakeCaches(['binnenzak-shell-1'])
    caches.keys.mockImplementation(async () => (volgorde.push('cache'), [...caches.set]))
    const wis = wipeOrigin({
      knownDatabases: [],
      caches,
      wachtOpWorker: () => lopend,
      serviceWorker: {
        getRegistrations: async () => (volgorde.push('registraties'), c.getRegistrations()),
      },
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(volgorde).toEqual([])
    // De registratie komt nu pas tot stand; het wissen moet ze zien en opheffen.
    c.regs.push({ unregister: vi.fn(async () => (c.regs.splice(0, 1), true)) })
    klaar()
    expect(await wis).toEqual({ ok: true, failed: [] })
    expect(c.regs).toHaveLength(0)
    expect(volgorde[0]).toBe('registraties')
    expect(volgorde.indexOf('cache')).toBeGreaterThan(volgorde.lastIndexOf('registraties'))
    expect(caches.set.size).toBe(0)
  })

  it('een lopende registratie die blijft hangen, houdt het wissen niet tegen (timeoutMs)', async () => {
    const caches = fakeCaches(['binnenzak-shell-1'])
    const result = await wipeOrigin({
      knownDatabases: [],
      caches,
      timeoutMs: 20,
      wachtOpWorker: () => new Promise(() => {}),
      serviceWorker: container(1),
    })
    expect(result).toEqual({ ok: true, failed: [] })
    expect(caches.set.size).toBe(0)
  })

  it('een wachtOpWorker die gooit, telt niet als fout en het wissen gaat door', async () => {
    const c = container(1)
    const result = await wipeOrigin({
      knownDatabases: [],
      wachtOpWorker: () => Promise.reject(new TypeError('x')),
      serviceWorker: c,
    })
    expect(result).toEqual({ ok: true, failed: [] })
    expect(c.regs).toHaveLength(0)
  })

  it('een mislukte stap service-worker houdt de andere stappen niet tegen', async () => {
    const local = memoryStorage({ a: INHOUD })
    const caches = fakeCaches(['binnenzak-shell-1'])
    const result = await wipeOrigin({
      knownDatabases: [],
      localStorage: () => local,
      caches,
      log: () => {},
      serviceWorker: { getRegistrations: async () => Promise.reject(new TypeError('x')) },
    })
    expect(result.failed).toEqual(['service-worker'])
    expect(local.map.size).toBe(0)
    expect(caches.set.size).toBe(0)
  })
})
