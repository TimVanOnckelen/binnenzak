import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { MARKER_TEXT, runConnectorContract, runLocalStoreContract } from './contract'
import { StorageError, ConflictError } from './errors'
import { createIndexedDbConnector, databaseName } from './indexeddb'

// Elke test een eigen, lege nep-IndexedDB: de tests delen niets.
runConnectorContract('indexeddb', () => {
  const connector = createIndexedDbConnector({ app: 'contract', indexedDB: new IDBFactory() })
  return { connector, cleanup: () => connector.close() }
}, { largeText: true, idOnCreate: true })

runLocalStoreContract('indexeddb', () => {
  const factory = new IDBFactory()
  const opened: { close(): void }[] = []
  const make = () => {
    const c = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: factory })
    opened.push(c)
    return c
  }
  return { store: make(), second: make, cleanup: () => opened.forEach((c) => c.close()) }
})

describe('indexeddb: specifiek', () => {
  it('de database heet binnenzak-<app> (een namespace per app, architectuur §5.4)', async () => {
    const factory = new IDBFactory()
    const c = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: factory })
    await c.save('{}', { id: 'a', name: 'a' })
    expect(databaseName('gezinsplan')).toBe('binnenzak-gezinsplan')
    expect((await factory.databases()).map((d) => d.name)).toEqual(['binnenzak-gezinsplan'])
    c.close()
  })

  it('twee tabbladen die tegelijk bewaren: precies één wint, de andere krijgt ConflictError', async () => {
    const factory = new IDBFactory()
    const a = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: factory })
    const b = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: factory })
    const r = await a.save('0', { id: 'plan', name: 'p' })
    const results = await Promise.allSettled([
      a.save('a', { ref: r, ifMatch: r.etag }),
      b.save('b', { ref: r, ifMatch: r.etag }),
    ])
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((x) => x.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toBeInstanceOf(ConflictError)
    a.close()
    b.close()
  })

  it('privémodus: kan de database niet open, dan een StorageError met alleen de naam', async () => {
    const broken = {
      open() {
        throw new DOMException(`geen opslag ${MARKER_TEXT}`, 'InvalidStateError')
      },
    } as unknown as IDBFactory
    const c = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: broken })
    const e = await c.save('x', { id: 'a' }).catch((err: unknown) => err)
    expect(e).toBeInstanceOf(StorageError)
    expect((e as StorageError).name).toBe('InvalidStateError')
    expect(String(e)).not.toContain(MARKER_TEXT)
    expect((e as Error).stack).not.toContain(MARKER_TEXT)
  })

  it('zonder IndexedDB in de browser: StorageError', async () => {
    const c = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: null })
    await expect(c.list()).rejects.toBeInstanceOf(StorageError)
  })

  it('na close opent de connector opnieuw', async () => {
    const factory = new IDBFactory()
    const c = createIndexedDbConnector({ app: 'gezinsplan', indexedDB: factory })
    const r = await c.save('x', { id: 'a', name: 'a' })
    c.close()
    expect((await c.open(r)).text).toBe('x')
    c.close()
  })
})
