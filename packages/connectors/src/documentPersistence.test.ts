// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CryptoError } from '@binnenzak/core'
import { expectNothingStored, watchIndexedDb } from '../../core/src/testkit'
import { CURRENT_KEY, ENCRYPTED_ORIGIN_KEY, createDocumentPersistence, safeErrorCode } from './documentPersistence'
import { ConflictError, NotSupportedError, StorageError } from './errors'
import { createMemoryConnector, type MemoryData } from './memory'

// #172: verhuisd uit Gezinsplan (usePlanStore.ts). De volgorde van bewaren (etag, `current`,
// herkomst, wachtrij) bewaakt ook apps/gezinsplan/src/usePlanStore.test.tsx, ongewijzigd.
// Alleen fictieve gegevens.

const A = '00000000-0000-4000-8000-0000000000a1'
const B = '00000000-0000-4000-8000-0000000000b2'
const TEKST = '{"plan":"Fictief kind Sam"}'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

const newData = (): MemoryData => ({ documents: new Map(), backups: [], meta: new Map() })

function setup() {
  const data = newData()
  const store = createMemoryConnector({ data })
  const log = vi.fn()
  const p = createDocumentPersistence({ store, recordName: 'testapp', log })
  return { data, store, log, p }
}

describe('namen', () => {
  it('de meta-sleutels zijn onveranderd', () => {
    expect(CURRENT_KEY).toBe('current')
    expect(ENCRYPTED_ORIGIN_KEY).toBe('encryptedOrigin')
  })
})

describe('save', () => {
  it('een nieuw document: saveAtomic met metaEquals op current, en het oude record verdwijnt', async () => {
    const { data, store, p } = setup()
    const atomic = vi.spyOn(store, 'saveAtomic')
    const first = await p.save(TEKST, { id: A, origin: undefined })
    expect(atomic).toHaveBeenLastCalledWith(
      TEKST,
      { id: A, name: 'testapp' },
      { meta: { current: A, encryptedOrigin: undefined }, metaEquals: { current: undefined }, remove: [] },
    )
    await p.save('{"plan":"ander"}', { id: B, origin: undefined })
    expect(atomic).toHaveBeenLastCalledWith(
      '{"plan":"ander"}',
      { id: B, name: 'testapp' },
      { meta: { current: B, encryptedOrigin: undefined }, metaEquals: { current: A }, remove: [{ id: A, etag: first.etag }] },
    )
    expect([...data.documents.keys()]).toEqual([B])
    expect(data.meta.get('current')).toBe(B)
    expect(p.current()?.id).toBe(B)
  })

  it('hetzelfde document: save met ifMatch op de laatste etag', async () => {
    const { store, p } = setup()
    const ref = await p.save(TEKST, { id: A, origin: undefined })
    const save = vi.spyOn(store, 'save')
    const atomic = vi.spyOn(store, 'saveAtomic')
    const next = await p.save('{"plan":"v2"}', { id: A, origin: undefined })
    expect(save).toHaveBeenCalledWith('{"plan":"v2"}', { ref, ifMatch: ref.etag })
    expect(atomic).not.toHaveBeenCalled()
    expect(p.current()).toEqual(next)
  })

  it('een gewijzigde herkomst: saveAtomic met de meta, in dezelfde transactie als het document', async () => {
    const { data, store, p } = setup()
    const ref = await p.save(TEKST, { id: A, origin: undefined })
    const atomic = vi.spyOn(store, 'saveAtomic')
    await p.save(TEKST, { id: A, origin: A })
    expect(atomic).toHaveBeenCalledWith(TEKST, { ref, ifMatch: ref.etag }, { meta: { encryptedOrigin: A } })
    expect(data.meta.get('encryptedOrigin')).toBe(A)
    // Daarna weer een gewone save: de vlag staat er al.
    const save = vi.spyOn(store, 'save')
    await p.save(TEKST, { id: A, origin: A })
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('een ConflictError (ander tabblad) stopt de wachtrij en gaat door naar de aanroeper', async () => {
    const { data, store, p } = setup()
    await p.save(TEKST, { id: A, origin: undefined })
    // Een ander "tabblad" bewaart hetzelfde document.
    const other = createDocumentPersistence({ store, recordName: 'testapp' })
    other.adopt((await store.list())[0], undefined)
    await other.save('{"plan":"van het andere tabblad"}', { id: A, origin: undefined })

    await expect(p.save('{"plan":"van dit tabblad"}', { id: A, origin: undefined })).rejects.toBeInstanceOf(ConflictError)
    expect(p.stopped()).toBe(true)
    const task = vi.fn(async () => {})
    p.schedule(task)
    await p.flush()
    expect(task).not.toHaveBeenCalled()
    expect((await store.open((await store.list())[0])).text).toBe('{"plan":"van het andere tabblad"}')
    expect(data.documents.size).toBe(1)
  })

  it('een andere fout stopt de wachtrij niet', async () => {
    const { store, p } = setup()
    vi.spyOn(store, 'saveAtomic').mockRejectedValueOnce(new StorageError('QuotaExceededError'))
    await expect(p.save(TEKST, { id: A, origin: undefined })).rejects.toBeInstanceOf(StorageError)
    expect(p.stopped()).toBe(false)
  })
})

describe('schedule en flush', () => {
  it('één bewerking tegelijk; een taak die nog niet gestart is, neemt de nieuwste', async () => {
    const { p } = setup()
    const order: string[] = []
    let release!: () => void
    const blocker = new Promise<void>((r) => (release = r))
    p.schedule(async () => {
      order.push('eerste start')
      await blocker
      order.push('eerste klaar')
    })
    await Promise.resolve()
    p.schedule(async () => void order.push('tweede'))
    p.schedule(async () => void order.push('derde'))
    release()
    await p.flush()
    expect(order).toEqual(['eerste start', 'eerste klaar', 'derde'])
  })
})

describe('readOrigin (fail-closed)', () => {
  it('geeft de vlag terug, of undefined zonder vlag', async () => {
    const { p } = setup()
    expect(await p.readOrigin(A)).toBeUndefined()
    await p.save(TEKST, { id: A, origin: A })
    expect(await p.readOrigin(A)).toBe(A)
  })

  it('bij een leesfout geldt het document als versleuteld, en de log krijgt alleen een vaste bewerking en een code', async () => {
    const { store, log, p } = setup()
    vi.spyOn(store, 'getMeta').mockRejectedValue(Object.assign(new Error(TEKST), { name: 'Fictief kind Sam' }))
    expect(await p.readOrigin(A)).toBe(A)
    expect(log).toHaveBeenCalledWith('herkomst-lezen', 'onbekende fout')
    expect(JSON.stringify(log.mock.calls)).not.toContain('Sam')
  })

  it('een CryptoError logt zijn vaste code', async () => {
    const { store, log, p } = setup()
    vi.spyOn(store, 'getMeta').mockRejectedValue(new CryptoError('vergrendeld'))
    expect(await p.readOrigin(A)).toBe(A)
    expect(log).toHaveBeenCalledWith('herkomst-lezen', 'vergrendeld')
  })

  it('safeErrorCode geeft nooit de melding', () => {
    expect(safeErrorCode(new DOMException(TEKST, 'QuotaExceededError'))).toBe('QuotaExceededError')
    expect(safeErrorCode({ name: '<script>' })).toBe('onbekende fout')
  })
})

describe('openStored en adopt', () => {
  it('opent een record zonder het huidige te wijzigen; adopt maakt het het huidige', async () => {
    const { p } = setup()
    const ref = await p.save(TEKST, { id: A, origin: A })
    p.reset()
    expect(p.current()).toBeNull()
    const opened = await p.openStored(A)
    expect(opened.text).toBe(TEKST)
    expect(p.current()).toBeNull()
    p.adopt(opened.ref, A)
    expect(p.current()?.etag).toBe(ref.etag)
  })
})

describe('clear', () => {
  it('wacht op een lopende bewaring, wist daarna alles en vergeet het huidige document', async () => {
    const { data, p } = setup()
    p.schedule(async () => {
      await p.save(TEKST, { id: A, origin: A })
    })
    await p.clear()
    expect(data.documents.size).toBe(0)
    expect(data.meta.size).toBe(0)
    expect(p.current()).toBeNull()
    expect(p.stopped()).toBe(false)
  })

  it('verdraagt NotSupportedError (geen IndexedDB: er kan niets staan)', async () => {
    const { store, p } = setup()
    vi.spyOn(store, 'clear').mockRejectedValue(new NotSupportedError())
    await expect(p.clear()).resolves.toBeUndefined()
  })

  it('elke andere fout gaat door (nooit een vals "alles gewist"), en de wachtrij blijft bruikbaar', async () => {
    const { store, p } = setup()
    vi.spyOn(store, 'clear').mockRejectedValueOnce(new StorageError('UnknownError'))
    await expect(p.clear()).rejects.toBeInstanceOf(StorageError)
    const task = vi.fn(async () => {})
    p.schedule(task)
    await p.flush()
    expect(task).toHaveBeenCalled()
  })

  it('na een conflict mag er na clear weer bewaard worden', async () => {
    const { store, p } = setup()
    vi.spyOn(store, 'saveAtomic').mockRejectedValueOnce(new ConflictError())
    await expect(p.save(TEKST, { id: A, origin: undefined })).rejects.toBeInstanceOf(ConflictError)
    await p.clear()
    expect(p.stopped()).toBe(false)
    await expect(p.save(TEKST, { id: A, origin: undefined })).resolves.toMatchObject({ id: A })
  })
})

describe('de modus shared bewaart niets (memory-connector, ADR-0007)', () => {
  it('bewaren, de wachtrij en clear laten niets achter in Storage of IndexedDB', async () => {
    const watched = watchIndexedDb()
    const { data, p } = setup()
    p.schedule(async () => {
      await p.save(TEKST, { id: A, origin: A })
    })
    await p.flush()
    await p.save('{"plan":"ander"}', { id: B, origin: undefined })
    expect(await p.readOrigin(B)).toBeUndefined()
    await expectNothingStored(watched, [localStorage, sessionStorage])
    await p.clear()
    expect(data.documents.size).toBe(0)
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })
})
