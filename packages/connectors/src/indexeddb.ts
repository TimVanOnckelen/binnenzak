/*
 * IndexedDB-connector: de standaardopslag op dit toestel (ADR-0002 punt 4, architectuur §5.3).
 *
 * Waarom IndexedDB en geen localStorage meer: localStorage heeft een quota van ±5 miljoen tekens
 * en kent geen transacties. Een IndexedDB-transactie is atomair, ook tussen tabbladen. Daardoor
 * kan `ifMatch` hier echt een conflict tussen twee open tabbladen met hetzelfde plan tegenhouden:
 * de vergelijking en het schrijven gebeuren in één `readwrite`-transactie, zonder race.
 *
 * Privacy (ADR-0001): alles blijft in de browser. Deze connector kent geen sleutels: sinds #12
 * (ADR-0004) omhult encrypted.ts hem en staat hier in `text` alleen nog een versleuteld record.
 * Fouten van de browser gaan door met alleen hun naam (errors.ts).
 *
 * Geen runtime-dependency (idb, dexie…): de paar regels hieronder volstaan, en elke dependency
 * in de opslaglaag is code die bij inhoud kan.
 */
import { appDocumentDatabase } from '@binnenzak/core'
import { ConflictError, NotFoundError, StorageError, toConnectorError } from './errors'
import { MAX_BACKUPS } from './types'
import type { AtomicExtra, BackupRecord, Capabilities, DocumentRef, LocalStore, OpenResult, ReplaceTextsInput, SaveOptions } from './types'

const DB_VERSION = 1
const DOCUMENTS = 'documents'
const BACKUPS = 'backups'
const META = 'meta'
const ALL_STORES = [DOCUMENTS, BACKUPS, META]

/**
 * Eén database per app (architectuur §5.4): apps op dezelfde origin zien elkaars data niet.
 * De naam komt uit core (originDatabases.ts), zodat het wissen over alle apps dezelfde naam kent.
 */
export const databaseName = (app: string): string => appDocumentDatabase(app)

interface StoredDoc {
  id: string
  name: string
  text: string
  etag: string
  updatedAt: string
}

interface StoredMeta {
  key: string
  value: unknown
}

const CAPABILITIES: Capabilities = { list: true, delete: true, conflictDetection: true, overwrite: true }

const toRef = (d: StoredDoc): DocumentRef => ({ connector: 'indexeddb', id: d.id, name: d.name, etag: d.etag, updatedAt: d.updatedAt })

/**
 * Voert `body` uit in één transactie en wacht tot die gecommit is. `body` werkt met callbacks
 * (geen await): een transactie sluit zodra er geen verzoek meer loopt, en niet elke browser
 * houdt ze open over een microtask heen. Een fout die `body` via `fail` meldt, breekt de
 * transactie af: dan is er niets geschreven.
 */
function transact<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction, fail: (e: unknown) => void, result: (v: T) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let failure: unknown = null
    let value: T
    let tx: IDBTransaction
    try {
      tx = db.transaction(stores, mode)
    } catch (e) {
      reject(toConnectorError(e))
      return
    }
    const fail = (e: unknown) => {
      if (failure === null) failure = e
      try {
        tx.abort()
      } catch {
        // Al afgebroken of al klaar: de oorspronkelijke fout telt.
      }
    }
    tx.oncomplete = () => (failure === null ? resolve(value) : reject(toConnectorError(failure)))
    tx.onabort = () => reject(toConnectorError(failure ?? tx.error ?? new StorageError('AbortError')))
    // Een mislukt verzoek breekt de transactie af; de fout komt via onabort binnen.
    tx.onerror = (ev) => {
      if (failure === null) failure = tx.error ?? (ev.target as IDBRequest | null)?.error
    }
    try {
      body(tx, fail, (v) => (value = v))
    } catch (e) {
      fail(e)
    }
  })
}

export interface IndexedDbOptions {
  app: string
  /** Injecteerbaar voor tests (fake-indexeddb). `null`: deze browser heeft geen IndexedDB. */
  indexedDB?: IDBFactory | null
}

export function createIndexedDbConnector(opts: IndexedDbOptions): LocalStore {
  const name = databaseName(opts.app)
  const factory = opts.indexedDB === undefined ? (globalThis.indexedDB ?? null) : opts.indexedDB
  let dbPromise: Promise<IDBDatabase> | null = null
  const trimListeners = new Set<(dropped: number) => void>()

  /** Voert een schrijfactie uit en meldt pas ná het slagen hoeveel back-ups wegvielen (B-32). */
  async function reportTrim<T>(run: (dropped: number[]) => Promise<T>): Promise<T> {
    const dropped: number[] = []
    const result = await run(dropped)
    if (dropped.length) {
      for (const l of [...trimListeners]) {
        try {
          l(dropped.length)
        } catch {
          // Een luisteraar mag de opslag nooit breken.
        }
      }
    }
    return result
  }

  function connect(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      if (!factory) return reject(new StorageError('NotSupportedError'))
      let req: IDBOpenDBRequest
      try {
        // Privémodus in Firefox en oudere Safari: dit gooit of geeft onerror. De app gaat dan
        // verder zonder automatisch bewaren, met een melding.
        req = factory.open(name, DB_VERSION)
      } catch (e) {
        return reject(toConnectorError(e))
      }
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(DOCUMENTS)) db.createObjectStore(DOCUMENTS, { keyPath: 'id' })
        if (!db.objectStoreNames.contains(BACKUPS)) db.createObjectStore(BACKUPS, { keyPath: 'id', autoIncrement: true })
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'key' })
      }
      req.onsuccess = () => {
        const db = req.result
        // Een ander tabblad met een nieuwere versie wil upgraden (of de database verwijderen):
        // loslaten, zodat het niet blijft hangen. De volgende aanroep opent opnieuw.
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        db.onclose = () => {
          dbPromise = null
        }
        resolve(db)
      }
      req.onerror = () => reject(toConnectorError(req.error))
      // Een ander tabblad houdt een oude versie open. We wachten niet eindeloos: zonder antwoord
      // blijft de app laden. Komt pas voor bij een tweede databaseversie.
      req.onblocked = () => reject(new StorageError('BlockedError'))
    })
    dbPromise = p
    p.catch(() => {
      if (dbPromise === p) dbPromise = null
    })
    return p
  }

  async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
    try {
      return await fn(await connect())
    } catch (e) {
      throw toConnectorError(e)
    }
  }

  /**
   * Leest het bestaande record, controleert `ifMatch` en schrijft, binnen de transactie van de
   * oproeper. `then` loopt pas na een geslaagde put, in dezelfde transactie.
   */
  function putChecked(
    tx: IDBTransaction,
    text: string,
    o: SaveOptions,
    fail: (e: unknown) => void,
    then: (d: StoredDoc) => void,
  ) {
    const docs = tx.objectStore(DOCUMENTS)
    const id = o.ref?.id ?? o.id ?? crypto.randomUUID()
    const get = docs.get(id)
    get.onsuccess = () => {
      const existing = get.result as StoredDoc | undefined
      // Zonder ifMatch alleen aanmaken; met ifMatch alleen de verwachte versie overschrijven.
      // Een verdwenen document met ifMatch is ook een conflict (zoals HTTP 412), geen aanmaken.
      if (o.ifMatch === undefined ? existing !== undefined : existing?.etag !== o.ifMatch) {
        fail(new ConflictError())
        return
      }
      const d: StoredDoc = {
        id,
        name: o.name ?? o.ref?.name ?? existing?.name ?? '',
        text,
        etag: crypto.randomUUID(),
        updatedAt: new Date().toISOString(),
      }
      docs.put(d).onsuccess = () => then(d)
    }
  }

  function putMeta(tx: IDBTransaction, entries: Record<string, unknown>) {
    const meta = tx.objectStore(META)
    for (const [key, value] of Object.entries(entries)) {
      if (value === undefined) meta.delete(key)
      else meta.put({ key, value } satisfies StoredMeta)
    }
  }

  /** De meta-voorwaarden van AtomicExtra, binnen de transactie van de oproeper. */
  function checkMeta(tx: IDBTransaction, extra: Pick<AtomicExtra, 'metaAbsent' | 'metaEquals'>, fail: (e: unknown) => void) {
    const meta = tx.objectStore(META)
    for (const k of extra.metaAbsent ?? []) {
      const r = meta.getKey(k)
      r.onsuccess = () => {
        if (r.result !== undefined) fail(new ConflictError())
      }
    }
    for (const [k, expected] of Object.entries(extra.metaEquals ?? {})) {
      const r = meta.get(k)
      r.onsuccess = () => {
        if ((r.result as StoredMeta | undefined)?.value !== expected) fail(new ConflictError())
      }
    }
  }

  /** B-32: houd de nieuwste MAX_BACKUPS over; de sleutel loopt op, dus de kleinste is de oudste. */
  function trimBackups(tx: IDBTransaction, dropped: number[]) {
    const store = tx.objectStore(BACKUPS)
    const keys = store.getAllKeys()
    keys.onsuccess = () => {
      const all = (keys.result as number[]).sort((a, b) => a - b)
      for (const k of all.slice(0, Math.max(0, all.length - MAX_BACKUPS))) {
        store.delete(k)
        dropped.push(k)
      }
    }
  }

  /** Verwijderen (met etag-controle), back-ups en meta, binnen de transactie van de oproeper. */
  function applyExtra(tx: IDBTransaction, extra: AtomicExtra, fail: (e: unknown) => void, dropped: number[], keepId?: string) {
    // Vergelijken en schrijven in dezelfde readwrite-transactie: een ander tabblad kan er niet
    // tussen komen, dus geen race tussen de controle en het verzetten van `current`.
    checkMeta(tx, extra, fail)
    const docs = tx.objectStore(DOCUMENTS)
    for (const r of extra.remove ?? []) {
      if (r.id === keepId) continue
      const get = docs.get(r.id)
      get.onsuccess = () => {
        const d = get.result as StoredDoc | undefined
        // Al weg of gewijzigd: iemand anders raakte de opslag aan. Stil overslaan zou een
        // verouderd beeld laten doorgaan en mogelijk een wees-record achterlaten.
        if (!d || d.etag !== r.etag) return fail(new ConflictError())
        docs.delete(r.id)
      }
    }
    const backups = tx.objectStore(BACKUPS)
    const at = new Date().toISOString()
    for (const b of extra.backups ?? []) backups.add({ text: b.text, reason: b.reason, at })
    if (extra.backups?.length) trimBackups(tx, dropped)
    putMeta(tx, extra.meta ?? {})
  }

  const connector: LocalStore = {
    id: 'indexeddb',
    capabilities: () => ({ ...CAPABILITIES }),

    list: () =>
      withDb((db) =>
        transact<DocumentRef[]>(db, [DOCUMENTS], 'readonly', (tx, _fail, result) => {
          // Alleen de velden van de ref; de tekst wordt wel gelezen (er is geen index zonder),
          // maar verlaat deze functie niet.
          const r = tx.objectStore(DOCUMENTS).getAll()
          r.onsuccess = () => result((r.result as StoredDoc[]).map(toRef))
        }),
      ),

    open: (ref?: DocumentRef) =>
      withDb((db) =>
        transact<OpenResult>(db, [DOCUMENTS], 'readonly', (tx, fail, result) => {
          if (!ref) return fail(new NotFoundError())
          const r = tx.objectStore(DOCUMENTS).get(ref.id)
          r.onsuccess = () => {
            const d = r.result as StoredDoc | undefined
            if (!d) return fail(new NotFoundError())
            result({ ref: toRef(d), text: d.text })
          }
        }),
      ),

    save: (text, o = {}) =>
      withDb((db) =>
        transact<DocumentRef>(db, [DOCUMENTS], 'readwrite', (tx, fail, result) => {
          putChecked(tx, text, o, fail, (d) => result(toRef(d)))
        }),
      ),

    delete: (ref) =>
      withDb((db) =>
        transact<void>(db, [DOCUMENTS], 'readwrite', (tx, fail) => {
          const docs = tx.objectStore(DOCUMENTS)
          const r = docs.getKey(ref.id)
          r.onsuccess = () => {
            if (r.result === undefined) return fail(new NotFoundError())
            docs.delete(ref.id)
          }
        }),
      ),

    getMeta: (key) =>
      withDb((db) =>
        transact<unknown>(db, [META], 'readonly', (tx, _fail, result) => {
          const r = tx.objectStore(META).get(key)
          r.onsuccess = () => result((r.result as StoredMeta | undefined)?.value)
        }),
      ),

    setMeta: (entries) =>
      withDb((db) => transact<void>(db, [META], 'readwrite', (tx) => putMeta(tx, entries))),

    saveAtomic: (text, o, extra: AtomicExtra) =>
      reportTrim((dropped) =>
        withDb((db) =>
          transact<DocumentRef>(db, ALL_STORES, 'readwrite', (tx, fail, result) => {
            putChecked(tx, text, o, fail, (d) => {
              applyExtra(tx, extra, fail, dropped, d.id)
              result(toRef(d))
            })
          }),
        ),
      ),

    commit: (extra) =>
      reportTrim((dropped) =>
        withDb((db) => transact<void>(db, ALL_STORES, 'readwrite', (tx, fail) => applyExtra(tx, extra, fail, dropped))),
      ),

    onBackupsTrimmed(listener) {
      trimListeners.add(listener)
      return () => {
        trimListeners.delete(listener)
      }
    },

    moveToBackup: (ref, reason, clearMeta = []) =>
      reportTrim((dropped) =>
        withDb((db) =>
          transact<number>(db, ALL_STORES, 'readwrite', (tx, fail, result) => {
            const docs = tx.objectStore(DOCUMENTS)
            const r = docs.get(ref.id)
            r.onsuccess = () => {
              const d = r.result as StoredDoc | undefined
              if (!d) return fail(new NotFoundError())
              // De ruwe tekst ongewijzigd: misschien kan een mens ze nog redden.
              const add = tx.objectStore(BACKUPS).add({ text: d.text, reason, at: new Date().toISOString() })
              add.onsuccess = () => result(add.result as number)
              trimBackups(tx, dropped)
              docs.delete(ref.id)
              const meta = tx.objectStore(META)
              for (const k of clearMeta) meta.delete(k)
            }
          }),
        ),
      ),

    listBackups: () =>
      withDb((db) =>
        transact<BackupRecord[]>(db, [BACKUPS], 'readonly', (tx, _fail, result) => {
          const r = tx.objectStore(BACKUPS).getAll()
          r.onsuccess = () => result(r.result as BackupRecord[])
        }),
      ),

    deleteBackup: (id) =>
      withDb((db) => transact<void>(db, [BACKUPS], 'readwrite', (tx) => {
        tx.objectStore(BACKUPS).delete(id)
      })),

    replaceTexts: (input: ReplaceTextsInput) =>
      withDb((db) =>
        transact<void>(db, ALL_STORES, 'readwrite', (tx, fail) => {
          checkMeta(tx, input, fail)
          const docs = tx.objectStore(DOCUMENTS)
          const wantedDocs = new Map(input.docs.map((d) => [d.id, d]))
          // Alles lezen en controleren in dezelfde transactie als het schrijven: geen race met
          // een ander tabblad. Een document of back-up erbij of eraf is een conflict.
          const allDocs = docs.getAll()
          allDocs.onsuccess = () => {
            const stored = allDocs.result as StoredDoc[]
            if (stored.length !== wantedDocs.size) return fail(new ConflictError())
            for (const d of stored) {
              const w = wantedDocs.get(d.id)
              if (!w || w.etag !== d.etag) return fail(new ConflictError())
            }
            for (const d of stored) docs.put({ ...d, text: wantedDocs.get(d.id)!.text })
          }
          const backups = tx.objectStore(BACKUPS)
          const wantedBackups = new Map(input.backups.map((b) => [b.id, b]))
          const allBackups = backups.getAll()
          allBackups.onsuccess = () => {
            const stored = allBackups.result as BackupRecord[]
            if (stored.length !== wantedBackups.size) return fail(new ConflictError())
            for (const b of stored) if (!wantedBackups.has(b.id)) return fail(new ConflictError())
            for (const b of stored) backups.put({ ...b, text: wantedBackups.get(b.id)!.text })
          }
          putMeta(tx, input.meta ?? {})
        }),
      ),

    clear: () =>
      withDb((db) =>
        transact<void>(db, ALL_STORES, 'readwrite', (tx) => {
          for (const s of ALL_STORES) tx.objectStore(s).clear()
        }),
      ),

    close() {
      const p = dbPromise
      dbPromise = null
      p?.then((db) => db.close()).catch(() => {})
    },
  }
  return connector
}

