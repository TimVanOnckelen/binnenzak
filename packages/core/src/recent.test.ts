import { IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceMode } from './devicePolicy'
import {
  RECENT_DATABASE,
  RECENT_MAX_PER_APP,
  RecentError,
  createRecentStore,
  type RecentStore,
  type RecentStoreOptions,
} from './recent'
import { wipeOrigin } from './wipe'
// Als tekst, voor test 17. Via Vite (?raw) en niet node:fs: dit pakket typecheckt zonder Node-types.
import bron from './recent.ts?raw'

// Spec docs/specs/startscherm.md §12.1 (#103). Elke test krijgt een eigen IDBFactory, zodat er
// geen toestand tussen tests lekt. "Sam Peeters" staat voor een naam die nooit in de lijst,
// een fout of een log mag belanden (B-22, ADR-0001).

const NAAM = 'Sam Peeters'

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

/** Klok die bij elke oproep een seconde verder staat, vanaf een vast tijdstip. */
function stepClock(start = Date.UTC(2026, 11, 15, 9, 0, 0)) {
  let t = start
  return () => {
    const d = new Date(t)
    t += 1_000
    return d
  }
}

const open: RecentStore[] = []
function store(opts: Partial<RecentStoreOptions> & { indexedDB: IDBFactory | null }): RecentStore {
  const s = createRecentStore({ app: 'gezinsplan', mode: () => 'personal', now: stepClock(), log: () => {}, ...opts })
  open.push(s)
  return s
}

afterEach(() => {
  for (const s of open.splice(0)) s.close()
  vi.restoreAllMocks()
})

/** Leest de ruwe records via een eigen verbinding, buiten de module om. */
async function rawRecords(factory: IDBFactory): Promise<unknown[]> {
  const names = (await factory.databases()).map((d) => d.name)
  if (!names.includes(RECENT_DATABASE)) return []
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(RECENT_DATABASE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  try {
    return await new Promise<unknown[]>((resolve, reject) => {
      const req = db.transaction('refs', 'readonly').objectStore('refs').getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

async function putRaw(factory: IDBFactory, records: unknown[]): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(RECENT_DATABASE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('refs', 'readwrite')
    for (const r of records) tx.objectStore('refs').put(r)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

async function expectCode(p: Promise<unknown>, code: RecentError['code']) {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  )
  expect(e).toBeInstanceOf(RecentError)
  expect((e as RecentError).code).toBe(code)
  return e as RecentError
}

describe('createRecentStore (#103, spec startscherm §12.1)', () => {
  it('1. voegt een verwijzing toe en geeft ze terug', async () => {
    const indexedDB = new IDBFactory()
    const at = new Date(Date.UTC(2026, 11, 15, 10, 0, 0))
    const s = store({ indexedDB, now: () => at })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    expect(await s.list()).toEqual([
      { id: `gezinsplan:indexeddb:${uuid(1)}`, app: 'gezinsplan', kind: 'indexeddb', key: uuid(1), at: at.toISOString() },
    ])
  })

  it('2. geeft de nieuwste eerst', async () => {
    const s = store({ indexedDB: new IDBFactory() })
    for (const n of [1, 2, 3]) await s.add({ kind: 'indexeddb', key: uuid(n) })
    expect((await s.list()).map((r) => r.key)).toEqual([uuid(3), uuid(2), uuid(1)])
  })

  it('3. maakt geen dubbel, maar werkt het tijdstip bij', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    await s.add({ kind: 'indexeddb', key: uuid(2) })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    const list = await s.list()
    expect(list.map((r) => r.key)).toEqual([uuid(1), uuid(2)])
    expect(list[0].at).toBe('2026-12-15T09:00:02.000Z')
    expect(await rawRecords(indexedDB)).toHaveLength(2)
  })

  it('4. houdt er hoogstens 10 bij, en de oudste verdwijnt ook uit de database', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    for (let n = 1; n <= RECENT_MAX_PER_APP + 1; n++) await s.add({ kind: 'indexeddb', key: uuid(n) })
    const list = await s.list()
    expect(list).toHaveLength(RECENT_MAX_PER_APP)
    expect(list.map((r) => r.key)).not.toContain(uuid(1))
    expect(list[0].key).toBe(uuid(11))
    expect(await rawRecords(indexedDB)).toHaveLength(RECENT_MAX_PER_APP)
  })

  it('4b. verwijdert bij een gelijk tijdstip het kleinste id', async () => {
    const indexedDB = new IDBFactory()
    const vast = new Date(Date.UTC(2026, 11, 15, 9, 0, 0))
    const s = store({ indexedDB, now: () => vast })
    for (let n = 1; n <= RECENT_MAX_PER_APP + 1; n++) await s.add({ kind: 'indexeddb', key: uuid(n) })
    expect((await s.list()).map((r) => r.key)).not.toContain(uuid(1))
  })

  it('5. houdt apps gescheiden', async () => {
    const indexedDB = new IDBFactory()
    const a = store({ indexedDB, app: 'a' })
    const b = store({ indexedDB, app: 'b' })
    await b.add({ kind: 'indexeddb', key: uuid(100) })
    for (let n = 1; n <= RECENT_MAX_PER_APP; n++) await a.add({ kind: 'indexeddb', key: uuid(n) })
    expect(await a.list()).toHaveLength(RECENT_MAX_PER_APP)
    expect((await b.list()).map((r) => r.key)).toEqual([uuid(100)])
    // a kan een record van b niet verwijderen, ook niet met het juiste id.
    await a.remove(`b:indexeddb:${uuid(100)}`)
    await a.clear()
    expect(await a.list()).toEqual([])
    expect((await b.list()).map((r) => r.key)).toEqual([uuid(100)])
  })

  it('6. verwijdert één verwijzing; een onbekend id is geen fout', async () => {
    const s = store({ indexedDB: new IDBFactory() })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    await s.add({ kind: 'indexeddb', key: uuid(2) })
    await s.remove(`gezinsplan:indexeddb:${uuid(1)}`)
    expect((await s.list()).map((r) => r.key)).toEqual([uuid(2)])
    await expect(s.remove(`gezinsplan:indexeddb:${uuid(9)}`)).resolves.toBeUndefined()
    await expect(s.remove('bestaat-niet')).resolves.toBeUndefined()
  })

  it('7. wist alles, ook zichtbaar na opnieuw openen', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    for (const n of [1, 2, 3]) await s.add({ kind: 'indexeddb', key: uuid(n) })
    await s.clear()
    expect(await s.list()).toEqual([])
    s.close()
    expect(await store({ indexedDB }).list()).toEqual([])
  })

  it('8. blokkeert wipeOrigin niet en is daarna leeg', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    // Bewust niet gesloten: de module moet zelf loslaten bij versionchange.
    const result = await wipeOrigin({ indexedDB, knownDatabases: [RECENT_DATABASE], blockedTimeoutMs: 200, timeoutMs: 1_000 })
    expect(result).toEqual({ ok: true, failed: [] })
    expect(await store({ indexedDB }).list()).toEqual([])
    // Dezelfde instantie opent na het wissen opnieuw en ziet ook niets.
    expect(await s.list()).toEqual([])
  })

  it('9. shared: de API doet niets en slaagt', async () => {
    const s = store({ indexedDB: new IDBFactory(), mode: () => 'shared' })
    await expect(s.add({ kind: 'indexeddb', key: uuid(1) })).resolves.toBeUndefined()
    expect(await s.list()).toEqual([])
    await expect(s.remove(`gezinsplan:indexeddb:${uuid(1)}`)).resolves.toBeUndefined()
    await expect(s.clear()).resolves.toBeUndefined()
  })

  it('10. shared: opent IndexedDB nooit en maakt de database niet aan', async () => {
    const indexedDB = new IDBFactory()
    const spy = vi.spyOn(indexedDB, 'open')
    const s = store({ indexedDB, mode: () => 'shared' })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    await s.list()
    await s.remove('x')
    await s.clear()
    expect(spy).not.toHaveBeenCalled()
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(RECENT_DATABASE)
  })

  it('11. stopt meteen bij een wissel naar shared tijdens de sessie', async () => {
    const indexedDB = new IDBFactory()
    let mode: DeviceMode = 'personal'
    const s = store({ indexedDB, mode: () => mode })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    mode = 'shared'
    expect(await s.list()).toEqual([])
    await s.add({ kind: 'indexeddb', key: uuid(2) })
    const raw = (await rawRecords(indexedDB)) as { key: string }[]
    expect(raw.map((r) => r.key)).toEqual([uuid(1)])
  })

  it('11b. leest de modus opnieuw vlak voor de transactie van add', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    await s.list() // verbinding open
    let calls = 0
    // Eerste lezing personal (vóór het openen), tweede shared (vlak voor de transactie).
    const s2 = store({ indexedDB, mode: () => (calls++ === 0 ? 'personal' : 'shared') })
    await s2.add({ kind: 'indexeddb', key: uuid(2) })
    expect(await rawRecords(indexedDB)).toEqual([])
  })

  it('12. bewaart alleen de velden uit de spec', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    await s.add({ kind: 'indexeddb', key: uuid(1), title: NAAM, inhoud: { gezin: [NAAM] } } as never)
    const raw = await rawRecords(indexedDB)
    expect(raw).toHaveLength(1)
    expect(Object.keys(raw[0] as object).sort()).toEqual(['app', 'at', 'id', 'key', 'kind', 'v'])
    expect((raw[0] as { v: number }).v).toBe(1)
    expect(JSON.stringify(raw)).not.toContain(NAAM)
    expect(JSON.stringify(await s.list())).not.toContain(NAAM)
  })

  it('13. weigert ongeldige invoer en schrijft dan niets', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    await expectCode(s.add({ kind: 'indexeddb', key: NAAM }), 'ongeldige-invoer')
    await expectCode(s.add({ kind: 'file', key: uuid(1) } as never), 'ongeldige-invoer')
    await expectCode(s.add({ kind: 'indexeddb', key: `${uuid(1)} ` }), 'ongeldige-invoer')
    await expectCode(s.add(null as never), 'ongeldige-invoer')
    await expectCode(s.add({ kind: 'indexeddb', key: 42 } as never), 'ongeldige-invoer')
    await expectCode(s.remove(42 as never), 'ongeldige-invoer')
    expect(() => createRecentStore({ app: 'Gezinsplan', mode: () => 'personal', indexedDB })).toThrow(RecentError)
    expect(() => createRecentStore({ app: 'a:b', mode: () => 'personal', indexedDB })).toThrow(RecentError)
    expect(() => createRecentStore({ app: 'a'.repeat(33), mode: () => 'personal', indexedDB })).toThrow(RecentError)
    expect(() => createRecentStore({ app: 'gezinsplan', mode: 'personal' as never, indexedDB })).toThrow(RecentError)
    expect(await rawRecords(indexedDB)).toEqual([])
  })

  it('14. zet geen naam in fouten, logs of de console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const log = vi.fn()
    const indexedDB = new IDBFactory()

    const s = store({ indexedDB, log })
    const e1 = await expectCode(s.add({ kind: 'indexeddb', key: NAAM }), 'ongeldige-invoer')

    const kapot = new IDBFactory()
    vi.spyOn(kapot, 'open').mockImplementation(() => {
      const err = new Error(NAAM)
      err.name = NAAM
      throw err
    })
    const s2 = store({ indexedDB: kapot, log })
    const e2 = await expectCode(s2.list(), 'opslag-mislukt')
    // Ook met de standaardlog (console.warn).
    const s3 = createRecentStore({ app: 'gezinsplan', mode: () => 'personal', indexedDB: kapot })
    open.push(s3)
    const e3 = await expectCode(s3.add({ kind: 'indexeddb', key: uuid(1) }), 'opslag-mislukt')

    expect(log).toHaveBeenCalledWith('open', 'onbekende fout')
    expect(warn).toHaveBeenCalled()
    const alles = JSON.stringify([
      [e1, e2, e3].map((e) => [e.message, e.name, e.code, String(e), e.stack, (e as { cause?: unknown }).cause]),
      log.mock.calls,
      warn.mock.calls,
      error.mock.calls,
      logSpy.mock.calls,
    ])
    expect(alles).not.toContain(NAAM)
    expect(alles).not.toContain('Sam')
  })

  it('14b. meldt een geblokkeerde open als opslag-mislukt met log Blocked', async () => {
    const indexedDB = new IDBFactory()
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      const req = {} as IDBOpenDBRequest
      queueMicrotask(() => req.onblocked?.call(req, new Event('blocked') as IDBVersionChangeEvent))
      return req
    })
    const log = vi.fn()
    await expectCode(store({ indexedDB, log }).list(), 'opslag-mislukt')
    expect(log).toHaveBeenCalledWith('open', 'Blocked')
  })

  it('15. slaat ongeldige records over zonder fout', async () => {
    const indexedDB = new IDBFactory()
    const s = store({ indexedDB })
    await s.add({ kind: 'indexeddb', key: uuid(1) })
    const goed = { id: `gezinsplan:indexeddb:${uuid(2)}`, v: 1, app: 'gezinsplan', kind: 'indexeddb', key: uuid(2), at: '2026-12-15T08:00:00.000Z' }
    await putRaw(indexedDB, [
      { ...goed, id: 'v2', v: 2 },
      { ...goed, id: 'extra', title: NAAM },
      { ...goed, id: 'sleutel', key: NAAM },
      { ...goed, id: 'datum', at: 'gisteren' },
      { ...goed, id: 'datum2', at: '2026-02-31T00:00:00.000Z' },
      { ...goed, id: 'soort', kind: 'file' },
      { ...goed, id: 'kapot-id' },
      { id: 'geen-velden', app: 'gezinsplan' },
    ])
    const list = await s.list()
    expect(list.map((r) => r.key)).toEqual([uuid(1)])
    // list schrijft niet: de ongeldige records staan er nog.
    expect(await rawRecords(indexedDB)).toHaveLength(9)
    // clear ruimt ze wel op.
    await s.clear()
    expect(await rawRecords(indexedDB)).toEqual([])
  })

  it('16. zonder IndexedDB: niet-ondersteund', async () => {
    const s = store({ indexedDB: null })
    await expectCode(s.list(), 'niet-ondersteund')
    await expectCode(s.add({ kind: 'indexeddb', key: uuid(1) }), 'niet-ondersteund')
  })

  it('17. bevat geen netwerkcode', () => {
    for (const woord of ['fetch', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'import(', 'innerHTML']) {
      expect(bron).not.toContain(woord)
    }
    // Als woord, want "gevalideerde" bevat de letters ook (spec §11: geen eval, geen dynamische import).
    expect(bron).not.toMatch(/\beval\s*\(|new Function/)
  })
})
