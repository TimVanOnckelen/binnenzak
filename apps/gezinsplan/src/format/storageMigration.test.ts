import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbConnector, createMemoryConnector, type LocalStore } from '@binnenzak/connectors'
import { fixture } from '../../../../packages/core/src/testkit'
import { serializePlan, type OpenedPlan } from './gezinsplan'
import {
  errorName,
  CURRENT_KEY,
  DOCUMENT_KEY,
  LEGACY_KEY,
  MIGRATED_KEY,
  startFromStores,
  type StorageLike,
} from './storageMigration'

// Spec docs/specs/bestandsformaat.md §5.1 en §11.11, sinds #11 met IndexedDB als bestemming.

const serialize = (o: OpenedPlan) => serializePlan(o.plan, o.meta, { sanitize: false })
const LEGACY = fixture('import/autosave.json').text
const PLAN_V2 = fixture('geldig/plan-v2.binnenzak').text
const SECRET = 'Geheime voornaam'

/** Een Storage in het geheugen, die bijhoudt wat er gelezen en geschreven wordt. */
class MemoryStorage implements StorageLike {
  data = new Map<string, string>()
  reads: string[] = []
  writes: string[] = []
  getItem(k: string) {
    this.reads.push(k)
    return this.data.has(k) ? this.data.get(k)! : null
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
  setItem(k: string, v: string) {
    this.writes.push(k)
    this.data.set(k, v)
  }
}

let log: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  log = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

const opts = { serialize }

/** Draai elke test tegen beide lokale stores: memory en (nep-)IndexedDB. */
const stores: [string, () => LocalStore][] = [
  ['memory', () => createMemoryConnector()],
  ['indexeddb', () => createIndexedDbConnector({ app: 'gezinsplan', indexedDB: new IDBFactory() })],
]

async function currentText(store: LocalStore): Promise<string | undefined> {
  const id = await store.getMeta(CURRENT_KEY)
  if (typeof id !== 'string') return undefined
  return (await store.open({ connector: store.id, id, name: '', etag: '' })).text
}

describe.each(stores)('§11.11 eenmalige migratie van localStorage naar %s', (_label, make) => {
  it('(a) alleen de oude sleutel: plan in IDB, localStorage leeg', async () => {
    const storage = new MemoryStorage()
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    const state = await startFromStores(storage, store, opts)
    expect(state).toMatchObject({ kind: 'loaded' })
    expect(state.kind === 'loaded' && state.opened.plan.familyMember.name).toBe('Sam')
    expect(storage.data.size).toBe(0)
    const doc = JSON.parse((await currentText(store))!)
    expect(doc).toMatchObject({ formatVersion: 1, app: 'gezinsplan', schemaVersion: 2 })
    expect(doc.payload.familyMember.name).toBe('Sam')
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
    // De ref wijst naar het record met het id van het plan.
    expect(state.kind === 'loaded' && state.ref.id).toBe(doc.id)
  })

  it('(a) alleen gezinsplan_document: byte-gelijk naar IDB, localStorage leeg', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    const state = await startFromStores(storage, store, opts)
    expect(state.kind).toBe('loaded')
    expect(await currentText(store)).toBe(PLAN_V2)
    expect(storage.data.size).toBe(0)
  })

  it('(b) beide sleutels: het document wint, de oude sleutel wordt een back-up', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    const state = await startFromStores(storage, store, opts)
    expect(state.kind).toBe('loaded')
    expect(await currentText(store)).toBe(PLAN_V2)
    expect((await store.listBackups()).map((b) => b.text)).toEqual([LEGACY])
    // Geen stille kopie (review #11): de gebruiker ziet het restant en kan het verwijderen.
    expect(state.recovered).toEqual([expect.objectContaining({ text: LEGACY, reason: 'oude-sleutel', id: expect.any(Number) })])
    expect(storage.data.size).toBe(0)
  })

  it('back-ups van een vorige sessie komen bij elke start terug, met hun id, tot ze verwijderd zijn', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    await startFromStores(storage, store, opts)
    const again = await startFromStores(new MemoryStorage(), store, opts)
    expect(again.kind).toBe('loaded')
    expect(again.recovered).toHaveLength(1)
    const [r] = again.recovered
    expect(r).toMatchObject({ text: LEGACY, reason: 'oude-sleutel' })
    await store.deleteBackup(r.id!)
    expect((await startFromStores(new MemoryStorage(), store, opts)).recovered).toEqual([])
  })

  it('(c) IDB-schrijven faalt: localStorage onaangeroerd, plan in het geheugen, de volgende start probeert opnieuw', async () => {
    const storage = new MemoryStorage()
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    const spy = vi.spyOn(store, 'saveAtomic').mockRejectedValueOnce(new DOMException(`vol: ${SECRET}`, 'QuotaExceededError'))
    const state = await startFromStores(storage, store, opts)
    expect(state).toMatchObject({ kind: 'unavailable', name: 'QuotaExceededError' })
    expect(state.kind === 'unavailable' && state.opened?.plan.familyMember.name).toBe('Sam')
    expect(storage.data.get(LEGACY_KEY)).toBe(LEGACY)
    expect(await store.getMeta(MIGRATED_KEY)).toBeUndefined()
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    expect(JSON.stringify(log.mock.calls)).toContain('QuotaExceededError')
    spy.mockRestore()
    const again = await startFromStores(storage, store, opts)
    expect(again.kind).toBe('loaded')
    expect(storage.data.size).toBe(0)
  })

  it('(c) teruglezen geeft iets anders: alles teruggedraaid, localStorage onaangeroerd', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    vi.spyOn(store, 'open').mockResolvedValueOnce({ ref: { connector: store.id, id: 'x', name: '', etag: 'x' }, text: 'anders' })
    const state = await startFromStores(storage, store, opts)
    expect(state.kind).toBe('unavailable')
    expect(storage.data.get(DOCUMENT_KEY)).toBe(PLAN_V2)
    expect(await store.getMeta(MIGRATED_KEY)).toBeUndefined()
    expect(await store.getMeta(CURRENT_KEY)).toBeUndefined()
    expect(await store.list()).toEqual([])
  })

  it('(d) onleesbare oude inhoud: als back-up in IDB bewaard (ongewijzigd), leeg plan, alleen het fouttype in de log', async () => {
    const storage = new MemoryStorage()
    const broken = `{"naam": "${SECRET}"`
    storage.setItem(LEGACY_KEY, broken)
    const store = make()
    const state = await startFromStores(storage, store, opts)
    expect(state).toMatchObject({ kind: 'empty' })
    expect(state.recovered.map((r) => r.text)).toEqual([broken])
    expect((await store.listBackups()).map((b) => b.text)).toEqual([broken])
    expect(storage.data.size).toBe(0)
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })

  it('(e) een tweede start doet niets meer met localStorage', async () => {
    const storage = new MemoryStorage()
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    const first = await startFromStores(storage, store, opts)
    const stored = await currentText(store)
    storage.reads = []
    const second = await startFromStores(storage, store, opts)
    expect(storage.reads).toEqual([])
    expect(await currentText(store)).toBe(stored)
    expect(second.kind === 'loaded' && second.opened.plan).toEqual(first.kind === 'loaded' && first.opened.plan)
  })

  it('marker gezet en toch restanten (oude versie of ander tabblad): gewist, niet gelezen', async () => {
    const storage = new MemoryStorage()
    const store = make()
    await store.setMeta({ [MIGRATED_KEY]: true })
    storage.setItem(LEGACY_KEY, `{"naam": "${SECRET}"}`)
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    storage.reads = []
    const state = await startFromStores(storage, store, opts)
    expect(state.kind).toBe('empty')
    expect(storage.reads).toEqual([])
    expect(storage.data.size).toBe(0)
    expect(await store.listBackups()).toEqual([])
  })

  it('niets bewaard: leeg, en de marker staat', async () => {
    const store = make()
    expect(await startFromStores(new MemoryStorage(), store, opts)).toEqual({ kind: 'empty', recovered: [] })
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
  })

  it('een nieuwer document in localStorage wordt ongewijzigd gemigreerd en blijft geblokkeerd', async () => {
    for (const [name, code] of [
      ['toekomst/schema-99.binnenzak', 'nieuwere-payload'],
      ['toekomst/format-2.binnenzak', 'nieuwere-envelop'],
      ['geldig/versleuteld.binnenzak', 'versleuteld'],
      // Versleuteling.md §5.5 en §8.1 test 22: lokaal bestaat geen versleutelde envelop (we bewaren met
      // de toestelsleutel). Zo'n record wordt dus nooit overschreven.
      ['geldig/versleuteld-pbkdf2.binnenzak', 'versleuteld'],
    ] as const) {
      const storage = new MemoryStorage()
      const text = fixture(name).text
      storage.setItem(DOCUMENT_KEY, text)
      const store = make()
      const state = await startFromStores(storage, store, opts)
      expect(state, name).toMatchObject({ kind: 'blocked', code })
      expect(await currentText(store), name).toBe(text)
      expect(await store.listBackups(), name).toEqual([])
    }
  })

  it('een kapot document en een geldige oude sleutel: de oude sleutel wordt het plan, het kapotte document een back-up', async () => {
    const storage = new MemoryStorage()
    const broken = `{"kapot": "${SECRET}"`
    storage.setItem(DOCUMENT_KEY, broken)
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    const state = await startFromStores(storage, store, opts)
    expect(state.kind === 'loaded' && state.opened.plan.familyMember.name).toBe('Sam')
    expect((await store.listBackups()).map((b) => b.text)).toEqual([broken])
    expect(storage.data.size).toBe(0)
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })

  it('twee tabbladen die tegelijk migreren: één plan, geen fout, localStorage leeg', async () => {
    const storage = new MemoryStorage()
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    const [a, b] = await Promise.all([startFromStores(storage, store, opts), startFromStores(storage, store, opts)])
    expect(a.kind).toBe('loaded')
    expect(b.kind).toBe('loaded')
    expect(await store.list()).toHaveLength(1)
    expect(storage.data.size).toBe(0)
  })
})

describe.each(stores)('#76: een mislukte migratie in %s laat niets achter en herhaalt zich niet', (_label, make) => {
  const mismatch = (store: LocalStore) =>
    vi.spyOn(store, 'open').mockResolvedValueOnce({ ref: { connector: store.id, id: 'x', name: '', etag: 'x' }, text: 'anders' })

  it('ReadbackMismatch met back-ups: ook de back-ups van die poging gaan terug, en de herhaling slaagt met precies één kopie', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    storage.setItem(LEGACY_KEY, LEGACY)
    const store = make()
    const spy = mismatch(store)
    expect((await startFromStores(storage, store, opts)).kind).toBe('unavailable')
    expect(await store.listBackups()).toEqual([])
    expect(await store.list()).toEqual([])
    expect(storage.data.size).toBe(2)
    spy.mockRestore()
    const again = await startFromStores(storage, store, opts)
    expect(again.kind).toBe('loaded')
    expect(await store.listBackups()).toHaveLength(1)
    expect(storage.data.size).toBe(0)
  })

  it('terugdraaien mislukt: een volgende start voegt geen kopieën toe', async () => {
    const storage = new MemoryStorage()
    storage.setItem(LEGACY_KEY, `{"kapot": "${SECRET}"`)
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    // De terugdraaiing zelf faalt helemaal: back-ups blijven staan.
    const spy = mismatch(store)
    vi.spyOn(store, 'commit').mockRejectedValue(new Error('stuk'))
    vi.spyOn(store, 'delete').mockRejectedValue(new Error('stuk'))
    vi.spyOn(store, 'deleteBackup').mockRejectedValue(new Error('stuk'))
    await startFromStores(storage, store, opts)
    spy.mockRestore()
    vi.restoreAllMocks()
    log = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (let i = 0; i < 3; i++) {
      mismatch(store)
      await startFromStores(storage, store, opts)
    }
    expect((await store.listBackups()).length).toBeLessThanOrEqual(1)
  })

  it('listBackups faalt tijdens de migratie: geen back-ups toegevoegd, localStorage blijft staan (#76)', async () => {
    const storage = new MemoryStorage()
    storage.setItem(LEGACY_KEY, `{"kapot": "${SECRET}"`)
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    const spy = vi.spyOn(store, 'listBackups').mockRejectedValue(new Error('stuk'))
    const state = await startFromStores(storage, store, opts)
    expect(state).toMatchObject({ kind: 'unavailable', deviceContent: true })
    expect(storage.getItem(LEGACY_KEY)).not.toBeNull()
    spy.mockRestore()
    expect(await store.listBackups()).toEqual([])
    expect(await store.getMeta(MIGRATED_KEY)).toBeUndefined()
  })

  it('unavailable: deviceContent is alleen false als localStorage leeg is én IndexedDB aantoonbaar leeg (#76)', async () => {
    const mk = (fill: (s: MemoryStorage) => void) => {
      const storage = new MemoryStorage()
      fill(storage)
      const store = make()
      vi.spyOn(store, 'getMeta').mockRejectedValue(new Error('stuk'))
      return startFromStores(storage, store, opts)
    }
    expect(await mk(() => {})).toMatchObject({ kind: 'unavailable', deviceContent: false })
    expect(await mk((s) => s.setItem(DOCUMENT_KEY, `{"kapot": "${SECRET}"`))).toMatchObject({ deviceContent: true })
    expect(await mk((s) => s.setItem(LEGACY_KEY, LEGACY))).toMatchObject({ deviceContent: true })
  })

  it('open faalt na de migratie: localStorage is leeg, maar het plan staat in IndexedDB, dus de wis-melding blijft (#76)', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    expect((await startFromStores(storage, store, opts)).kind).toBe('loaded')
    expect(storage.data.size).toBe(0)
    vi.spyOn(store, 'open').mockRejectedValue(new DOMException('stuk', 'UnknownError'))
    const state = await startFromStores(storage, store, opts)
    expect(state).toMatchObject({ kind: 'unavailable', name: 'UnknownError', deviceContent: true })
  })

  it('getMeta faalt terwijl IndexedDB een plan en een back-up bevat: de wis-melding blijft (#76)', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    storage.setItem(LEGACY_KEY, `{"kapot": "${SECRET}"`)
    const store = make()
    await startFromStores(storage, store, opts)
    expect(storage.data.size).toBe(0)
    vi.spyOn(store, 'getMeta').mockRejectedValue(new DOMException('stuk', 'UnknownError'))
    expect(await startFromStores(storage, store, opts)).toMatchObject({ kind: 'unavailable', deviceContent: true })
  })

  it('alleen een back-up in IndexedDB telt ook als inhoud (#76)', async () => {
    const store = make()
    await store.commit({ backups: [{ text: `{"kapot": "${SECRET}"`, reason: 'ongeldig' }] })
    vi.spyOn(store, 'getMeta').mockRejectedValue(new Error('stuk'))
    expect(await startFromStores(new MemoryStorage(), store, opts)).toMatchObject({ kind: 'unavailable', deviceContent: true })
  })

  it('IndexedDB is niet na te kijken (list of listBackups faalt): bij twijfel blijft de wis-melding (#76)', async () => {
    for (const m of ['list', 'listBackups'] as const) {
      const store = make()
      vi.spyOn(store, 'getMeta').mockRejectedValue(new Error('stuk'))
      vi.spyOn(store, m).mockRejectedValue(new Error('stuk'))
      expect(await startFromStores(new MemoryStorage(), store, opts)).toMatchObject({ kind: 'unavailable', deviceContent: true })
    }
  })

  it('terugval na een conflict, open faalt: de wis-melding blijft (#76)', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    // Een ander tabblad migreert "tegelijk": de eigen saveAtomic botst, de marker staat al.
    vi.spyOn(store, 'saveAtomic').mockImplementationOnce(async () => {
      const other = await store.save(PLAN_V2, { name: 'gezinsplan' })
      await store.setMeta({ [MIGRATED_KEY]: true, [CURRENT_KEY]: other.id })
      throw new DOMException('conflict', 'ConstraintError')
    })
    vi.spyOn(store, 'open').mockRejectedValue(new DOMException('stuk', 'UnknownError'))
    expect(await startFromStores(storage, store, opts)).toMatchObject({ kind: 'unavailable', deviceContent: true })
  })

  it('B-32: een vierde back-up verdringt de oudste (hoogstens 3)', async () => {
    const store = make()
    for (let i = 1; i <= 4; i++) await store.commit({ backups: [{ text: `b${i}`, reason: 'ongeldig' }] })
    expect((await store.listBackups()).map((b) => b.text)).toEqual(['b2', 'b3', 'b4'])
  })

  it('race bij het terugdraaien: een ander tabblad schreef het record opnieuw, dan blijven record en meta van dat tabblad staan (#76)', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    const spy = mismatch(store)
    vi.spyOn(store, 'commit').mockImplementationOnce(async () => {
      // Het andere tabblad migreert net opnieuw: zelfde id, andere etag, meta gezet.
      const [mine] = await store.list()
      await store.save((await store.open(mine)).text, { ref: mine, ifMatch: mine.etag, name: 'gezinsplan' })
      throw new Error('conflict')
    })
    const state = await startFromStores(storage, store, opts)
    spy.mockRestore()
    // Het andere tabblad had de migratie al gedaan: dit tabblad laadt dat plan.
    expect(state.kind).toBe('loaded')
    expect(await store.list()).toHaveLength(1)
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
    expect(await store.getMeta(CURRENT_KEY)).toBe((await store.list())[0].id)
  })

  it('terugdraaien met een weggevallen record zet de meta alleen terug als ze nog van deze poging is', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    const spy = mismatch(store)
    vi.spyOn(store, 'commit').mockImplementationOnce(async () => {
      // Een ander tabblad zet current op een ander document: de reset mag dat niet wissen.
      await store.setMeta({ [CURRENT_KEY]: 'ander-document' })
      throw new Error('conflict')
    })
    await startFromStores(storage, store, opts)
    spy.mockRestore()
    // Een blinde reset had de marker van het andere tabblad gewist.
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
  })

  it('de strikte remove faalt bij het terugdraaien: het record verdwijnt toch, en er blijft geen record zonder current', async () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    const store = make()
    const spy = mismatch(store)
    vi.spyOn(store, 'commit').mockRejectedValueOnce(new Error('conflict'))
    expect((await startFromStores(storage, store, opts)).kind).toBe('unavailable')
    expect(await store.list()).toEqual([])
    expect(await store.getMeta(CURRENT_KEY)).toBeUndefined()
    expect(await store.getMeta(MIGRATED_KEY)).toBeUndefined()
    spy.mockRestore()
    expect((await startFromStores(storage, store, opts)).kind).toBe('loaded')
    expect(storage.data.size).toBe(0)
  })

  // Privacyreview #76: terugdraaien mag nooit iets wissen dat (intussen) de enige kopie kan zijn.
  const BROKEN = `{"kapot": "${SECRET}"`
  const withBackup = () => {
    const storage = new MemoryStorage()
    storage.setItem(DOCUMENT_KEY, PLAN_V2)
    storage.setItem(LEGACY_KEY, BROKEN)
    return storage
  }

  it('tabblad B bewaarde intussen: record, meta én back-ups van de poging van A blijven staan, ook met een lege localStorage', async () => {
    const storage = withBackup()
    const store = make()
    const spy = mismatch(store)
    const del = vi.spyOn(store, 'deleteBackup')
    vi.spyOn(store, 'commit').mockImplementationOnce(async () => {
      // Tabblad B startte na de migratie van A: het wiste de restanten en bewaarde het plan.
      storage.data.clear()
      const [mine] = await store.list()
      await store.save(`${(await store.open(mine)).text} `, { ref: mine, ifMatch: mine.etag, name: 'gezinsplan' })
      throw new Error('conflict')
    })
    const state = await startFromStores(storage, store, opts)
    spy.mockRestore()
    expect(del).not.toHaveBeenCalled()
    expect((await store.listBackups()).map((b) => b.text)).toEqual([BROKEN])
    expect(await store.list()).toHaveLength(1)
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
    expect(state.kind).toBe('loaded')
    expect(state.recovered.map((r) => r.text)).toEqual([BROKEN])
  })

  it('list faalt bij het terugdraaien: niets verwijderd, geen meta-reset, geen back-ups gewist', async () => {
    const storage = withBackup()
    const store = make()
    const spy = mismatch(store)
    const commit = vi.spyOn(store, 'commit').mockRejectedValueOnce(new Error('stuk'))
    const list = vi.spyOn(store, 'list').mockRejectedValueOnce(new Error('stuk'))
    const del = vi.spyOn(store, 'delete')
    const delBackup = vi.spyOn(store, 'deleteBackup')
    await startFromStores(storage, store, opts)
    spy.mockRestore()
    expect(list).toHaveBeenCalled()
    // Alleen de eerste poging om terug te draaien; na de falende list niets meer.
    expect(commit).toHaveBeenCalledTimes(1)
    expect(del).not.toHaveBeenCalled()
    expect(delBackup).not.toHaveBeenCalled()
    const [rec] = await store.list()
    expect(rec).toBeDefined()
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
    expect(await store.getMeta(CURRENT_KEY)).toBe(rec.id)
    expect((await store.listBackups()).map((b) => b.text)).toEqual([BROKEN])
  })

  it('een save van een ander tabblad tussen list en verwijderen blijft staan (etag-controle), en de meta ook', async () => {
    const storage = withBackup()
    const store = make()
    const spy = mismatch(store)
    vi.spyOn(store, 'commit').mockRejectedValueOnce(new Error('tijdelijk'))
    const realList = store.list.bind(store)
    let saved = ''
    vi.spyOn(store, 'list').mockImplementationOnce(async () => {
      // De lijst toont nog de etag van A; meteen daarna bewaart tabblad B.
      const refs = await realList()
      const [mine] = refs
      saved = `${(await store.open(mine)).text} `
      await store.save(saved, { ref: mine, ifMatch: mine.etag, name: 'gezinsplan' })
      return refs
    })
    await startFromStores(storage, store, opts)
    spy.mockRestore()
    const [rec] = await store.list()
    expect((await store.open(rec)).text).toBe(saved)
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
    expect(await store.getMeta(CURRENT_KEY)).toBe(rec.id)
    expect((await store.listBackups()).map((b) => b.text)).toEqual([BROKEN])
  })

  it('het record is al weg (niet door deze poging): de meta blijft staan en de back-ups ook', async () => {
    const storage = withBackup()
    const store = make()
    const spy = mismatch(store)
    const del = vi.spyOn(store, 'deleteBackup')
    vi.spyOn(store, 'commit').mockImplementationOnce(async () => {
      const [mine] = await store.list()
      await store.delete(mine)
      throw new Error('conflict')
    })
    await startFromStores(storage, store, opts)
    spy.mockRestore()
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
    expect(del).not.toHaveBeenCalled()
    expect((await store.listBackups()).map((b) => b.text)).toEqual([BROKEN])
  })

  it('de meta is intussen van een ander tabblad: het record van deze poging blijft staan (geen record weg zonder meta-reset)', async () => {
    const storage = withBackup()
    const store = make()
    const spy = mismatch(store)
    vi.spyOn(store, 'commit').mockImplementationOnce(async () => {
      await store.setMeta({ [CURRENT_KEY]: 'ander-document' })
      throw new Error('conflict')
    })
    await startFromStores(storage, store, opts)
    spy.mockRestore()
    expect(await store.list()).toHaveLength(1)
    expect(await store.getMeta(MIGRATED_KEY)).toBe(true)
    expect((await store.listBackups()).map((b) => b.text)).toEqual([BROKEN])
  })

  it('geslaagd terugdraaien na één tijdelijke fout: record, meta en de back-ups van deze poging weg, localStorage intact', async () => {
    const storage = withBackup()
    const store = make()
    const spy = mismatch(store)
    vi.spyOn(store, 'commit').mockRejectedValueOnce(new Error('tijdelijk'))
    expect((await startFromStores(storage, store, opts)).kind).toBe('unavailable')
    spy.mockRestore()
    expect(await store.list()).toEqual([])
    expect(await store.getMeta(MIGRATED_KEY)).toBeUndefined()
    expect(await store.listBackups()).toEqual([])
    expect(storage.data.get(LEGACY_KEY)).toBe(BROKEN)
  })
})

describe.each(stores)('start: het bewaarde document in %s (opvolgpunt #10/PR #72)', (_label, make) => {
  async function withCurrent(text: string) {
    const store = make()
    await store.saveAtomic(text, { id: 'doc', name: 'gezinsplan' }, { meta: { [CURRENT_KEY]: 'doc', [MIGRATED_KEY]: true } })
    return store
  }

  it('geldig: geladen, met de ref (etag) van het record', async () => {
    const store = await withCurrent(PLAN_V2)
    const state = await startFromStores(new MemoryStorage(), store, opts)
    expect(state.kind).toBe('loaded')
    const listed = (await store.list())[0]
    expect(state.kind === 'loaded' && state.ref.etag).toBe(listed.etag)
  })

  for (const [what, text, code] of [
    ['geen JSON', `{"kapot": "${SECRET}"`, 'geen-json'],
    ['geen envelop', '[1,2]', 'geen-envelop'],
    ['ongeldig', fixture('ongeldig/kind-onbekend.binnenzak').text, 'ongeldig'],
    ['andere app', fixture('geldig/andere-app.binnenzak').text, 'andere-app'],
  ] as const) {
    it(`kapot (${what}): naar de back-ups, leeg plan, en het origineel wordt nooit overschreven`, async () => {
      const store = await withCurrent(text)
      const state = await startFromStores(new MemoryStorage(), store, opts)
      expect(state).toMatchObject({ kind: 'empty' })
      expect(state.recovered).toEqual([expect.objectContaining({ text, reason: code })])
      const backups = await store.listBackups()
      expect(backups).toEqual([expect.objectContaining({ text, reason: code })])
      // Het record is weg uit documents en `current` wijst nergens meer naar: de volgende
      // autosave maakt een nieuw record en kan de back-up niet raken.
      expect(await store.list()).toEqual([])
      expect(await store.getMeta(CURRENT_KEY)).toBeUndefined()
      expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    })
  }

  it('kapot en verplaatsen mislukt: blocked (ongeldig), het document blijft staan', async () => {
    const broken = `{"kapot": "${SECRET}"`
    const store = await withCurrent(broken)
    vi.spyOn(store, 'moveToBackup').mockRejectedValueOnce(new DOMException('x', 'QuotaExceededError'))
    const state = await startFromStores(new MemoryStorage(), store, opts)
    expect(state).toMatchObject({ kind: 'blocked', code: 'ongeldig' })
    expect(await currentText(store)).toBe(broken)
  })

  it('nieuwere payload: blocked met het plan om te tonen; nieuwere envelop: blocked zonder', async () => {
    const s99 = await withCurrent(fixture('toekomst/schema-99.binnenzak').text)
    const a = await startFromStores(new MemoryStorage(), s99, opts)
    expect(a).toMatchObject({ kind: 'blocked', code: 'nieuwere-payload' })
    expect(a.kind === 'blocked' && a.opened?.readOnly).toBe(true)
    const f2 = await withCurrent(fixture('toekomst/format-2.binnenzak').text)
    const b = await startFromStores(new MemoryStorage(), f2, opts)
    expect(b).toMatchObject({ kind: 'blocked', code: 'nieuwere-envelop' })
    expect(b.kind === 'blocked' && b.opened).toBeUndefined()
  })

  it('current ontbreekt maar er staat een document: dat wordt geladen in plaats van een leeg plan', async () => {
    const store = make()
    await store.setMeta({ [MIGRATED_KEY]: true })
    await store.save(PLAN_V2, { id: 'los', name: 'gezinsplan' })
    const state = await startFromStores(new MemoryStorage(), store, opts)
    expect(state.kind).toBe('loaded')
    expect(await store.getMeta(CURRENT_KEY)).toBe('los')
  })

  it('current wijst naar een verdwenen document: leeg plan', async () => {
    const store = make()
    await store.setMeta({ [MIGRATED_KEY]: true, [CURRENT_KEY]: 'weg' })
    const state = await startFromStores(new MemoryStorage(), store, opts)
    expect(state.kind).toBe('empty')
  })
})

describe('start zonder bruikbare IndexedDB (privémodus)', () => {
  it('unavailable met alleen de foutnaam; een plan uit localStorage wordt getoond maar niet gewist', async () => {
    const storage = new MemoryStorage()
    storage.setItem(LEGACY_KEY, LEGACY)
    const broken = { open() { throw new DOMException(SECRET, 'InvalidStateError') } } as unknown as IDBFactory
    const store = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: broken })
    const state = await startFromStores(storage, store, opts)
    expect(state).toMatchObject({ kind: 'unavailable', name: 'InvalidStateError' })
    expect(state.kind === 'unavailable' && state.opened?.plan.familyMember.name).toBe('Sam')
    expect(storage.data.get(LEGACY_KEY)).toBe(LEGACY)
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })
})

describe('errorName (allowlist)', () => {
  it('laat alleen letters door, nooit inhoud', () => {
    expect(errorName(Object.assign(new Error('x'), { name: 'QuotaExceededError' }))).toBe('QuotaExceededError')
    expect(errorName({ name: 'Sam Janssens heeft…' })).toBe('onbekende fout')
    expect(errorName({ name: 'a'.repeat(65) })).toBe('onbekende fout')
  })
})
