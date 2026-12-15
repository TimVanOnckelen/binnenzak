/*
 * Recente verwijzingen voor het startscherm (#103, spec docs/specs/startscherm.md §4–§6, §9–§11).
 *
 * Een verwijzing is bewust alleen `{ id, v, app, kind, key, at }`: geen titel, geen bestandsnaam,
 * geen inhoud (B-22, spec §4.3). Daardoor bevat de lijst geen inhoud of namen, alleen een beperkt
 * gebruiksgegeven (`at`), en wordt ze niet met de toestelsleutel versleuteld: zo kan het startscherm
 * ze lezen zonder ontgrendelde sleutel. Die uitzondering op ADR-0004 staat in B-30, spec §5.2 en
 * docs/specs/versleuteling.md §3.5 en §12. Een nieuw veld met inhoud of namen vraagt versleuteling.
 * Bestandshandles worden in v1 niet bewaard (ADR-0015): `kind` kent alleen `indexeddb`.
 *
 * Privacy (ADR-0001): de module praat alleen met IndexedDB in deze browser. Logs en fouten
 * bevatten een vaste bewerking en een foutnaam uit de allowlist van `safeErrorName`, nooit een
 * key, een id of de boodschap van een browserfout (die kan inhoud citeren).
 *
 * Gedeeld toestel (ADR-0007, B-01): `mode()` wordt bij elke oproep gelezen. In `shared` wordt
 * IndexedDB nooit geopend, want openen maakt de database al aan en laat dan een spoor na.
 *
 * Bewust geen import uit @binnenzak/connectors: core hangt niet af van connectors. Het patroon
 * (lazy open, loslaten bij versionchange) volgt packages/connectors/src/indexeddb.ts.
 */
import type { DeviceMode } from './devicePolicy'
import { safeErrorName } from './wipe'

export const RECENT_DATABASE = 'binnenzak-recent'
export const RECENT_MAX_PER_APP = 10

const DB_VERSION = 1
const STORE = 'refs'
const APP_INDEX = 'app'
const RECORD_VERSION = 1

export type RecentKind = 'indexeddb'

export interface RecentRef {
  id: string
  app: string
  kind: RecentKind
  key: string
  at: string
}

export interface RecentInput {
  kind: RecentKind
  key: string
}

export type RecentErrorCode = 'ongeldige-invoer' | 'niet-ondersteund' | 'opslag-mislukt'

// Vaste boodschappen: een boodschap met de ongeldige waarde erin kan een naam lekken naar een
// foutmelding, een log of een diagnoserapport (spec §10, ADR-0001).
const MESSAGES: Record<RecentErrorCode, string> = {
  'ongeldige-invoer': 'Recente verwijzingen: ongeldige invoer.',
  'niet-ondersteund': 'Recente verwijzingen: IndexedDB is niet beschikbaar.',
  'opslag-mislukt': 'Recente verwijzingen: de opslag is mislukt.',
}

export class RecentError extends Error {
  readonly code: RecentErrorCode
  constructor(code: RecentErrorCode) {
    // Bewust geen `cause`: de oorspronkelijke browserfout kan inhoud in haar boodschap dragen.
    super(MESSAGES[code])
    this.name = 'RecentError'
    this.code = code
  }
}

export type RecentLogOp = 'add' | 'list' | 'remove' | 'clear' | 'open'

export interface RecentStoreOptions {
  app: string
  /** Per oproep gelezen: wordt de modus `shared` tijdens de sessie, dan stopt de module meteen. */
  mode: () => DeviceMode
  /** Injecteerbaar voor tests. `null`: deze browser heeft geen IndexedDB. */
  indexedDB?: IDBFactory | null
  now?: () => Date
  /** Alleen een vaste bewerking en een foutnaam uit de allowlist (`safeErrorName`). */
  log?: (op: RecentLogOp, errorName: string) => void
}

export interface RecentStore {
  add(input: RecentInput): Promise<void>
  list(): Promise<RecentRef[]>
  remove(id: string): Promise<void>
  clear(): Promise<void>
  close(): void
}

interface StoredRecentRef extends RecentRef {
  v: 1
}

// Het app-patroon sluit `:` uit, zodat `${app}:` een ondubbelzinnig voorvoegsel van het id is.
const APP_PATTERN = /^[a-z][a-z0-9-]{0,31}$/
// Een UUID als key (spec §4.2): zo kan er ook door een bug geen titel of naam als sleutel in.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const RECORD_KEYS = ['app', 'at', 'id', 'key', 'kind', 'v']
// Bovengrens voor een id bij remove: ruim boven app (32) + kind + UUID (36), zodat een te lange
// string niet eens in een IndexedDB-verzoek terechtkomt.
const MAX_ID_LENGTH = 128

const recordId = (app: string, kind: RecentKind, key: string) => `${app}:${kind}:${key}`

function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO_PATTERN.test(v)) return false
  const t = Date.parse(v)
  // Round-trip: vangt datums zoals 31 februari, die Date.parse stil doorschuift.
  return Number.isFinite(t) && new Date(t).toISOString() === v
}

/**
 * Strikte lezer: alles wat niet exact de vorm van spec §4.1 heeft, telt niet mee. Een record met
 * een extra veld (bv. een titel van een oudere of kwaadwillige schrijver) wordt nooit doorgegeven.
 */
function toRef(raw: unknown, app: string): RecentRef | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const keys = Object.keys(raw).sort()
  if (keys.length !== RECORD_KEYS.length || keys.some((k, i) => k !== RECORD_KEYS[i])) return null
  const r = raw as Record<string, unknown>
  if (r.v !== RECORD_VERSION || r.app !== app || r.kind !== 'indexeddb') return null
  if (typeof r.key !== 'string' || !UUID_PATTERN.test(r.key)) return null
  if (r.id !== recordId(app, 'indexeddb', r.key)) return null
  if (!isIsoDate(r.at)) return null
  return { id: r.id, app, kind: 'indexeddb', key: r.key, at: r.at }
}

/** Nieuwste eerst; bij gelijke `at` het grootste id eerst, zodat het kleinste id als oudste telt (§4.4). */
const newestFirst = (a: { at: string; id: string }, b: { at: string; id: string }) =>
  a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0

/**
 * Voert `body` uit in één transactie en wacht tot die gecommit is. `body` werkt met callbacks:
 * een transactie sluit zodra er geen verzoek meer loopt. Mislukt er iets, dan breekt de hele
 * transactie af en is er niets geschreven (spec §10).
 */
function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  body: (store: IDBObjectStore, result: (v: T) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let value: T
    let tx: IDBTransaction
    try {
      tx = db.transaction(STORE, mode)
    } catch (e) {
      reject(e)
      return
    }
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error ?? new DOMException('', 'AbortError'))
    try {
      body(tx.objectStore(STORE), (v) => (value = v))
    } catch (e) {
      try {
        tx.abort()
      } catch {
        // Al afgebroken: onabort meldt het.
      }
      reject(e)
    }
  })
}

export function createRecentStore(opts: RecentStoreOptions): RecentStore {
  if (typeof opts !== 'object' || opts === null) throw new RecentError('ongeldige-invoer')
  const { app } = opts
  if (typeof app !== 'string' || !APP_PATTERN.test(app)) throw new RecentError('ongeldige-invoer')
  // Zonder modusfunctie kunnen we `shared` niet uitsluiten: dan liever niets (fail-closed).
  if (typeof opts.mode !== 'function') throw new RecentError('ongeldige-invoer')

  const factory = opts.indexedDB === undefined ? (globalThis.indexedDB ?? null) : opts.indexedDB
  const now = opts.now ?? (() => new Date())
  const log = opts.log ?? ((op: RecentLogOp, name: string) => console.warn('Recente verwijzingen:', op, name))

  // Alles behalve exact 'personal' telt als gedeeld: een onverwachte waarde mag nooit opslag openen.
  const isShared = () => {
    try {
      return opts.mode() !== 'personal'
    } catch {
      return true
    }
  }

  let dbPromise: Promise<IDBDatabase> | null = null
  let current: IDBDatabase | null = null
  // Verhoogt bij elke release: een open die nog liep toen we loslieten (bv. bij een wissel naar
  // `shared`), mag achteraf geen verbinding meer achterlaten die wipeOrigin tegenhoudt.
  let generation = 0

  function release() {
    generation++
    current?.close()
    current = null
    dbPromise = null
  }

  function connect(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise
    const gen = generation
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      if (!factory) return reject(new RecentError('niet-ondersteund'))
      let settled = false
      const fail = (name: string) => {
        if (settled) return
        settled = true
        log('open', name)
        reject(new RecentError('opslag-mislukt'))
      }
      let req: IDBOpenDBRequest
      try {
        req = factory.open(RECENT_DATABASE, DB_VERSION)
      } catch (e) {
        // Privévenster in sommige browsers, of een kapotte factory.
        return fail(safeErrorName(e))
      }
      req.onupgradeneeded = () => {
        const db = req.result
        const store = db.objectStoreNames.contains(STORE)
          ? req.transaction!.objectStore(STORE)
          : db.createObjectStore(STORE, { keyPath: 'id' })
        if (!store.indexNames.contains(APP_INDEX)) store.createIndex(APP_INDEX, 'app', { unique: false })
      }
      req.onsuccess = () => {
        const db = req.result
        // Kwam het succes pas na een blokkering die we al als fout meldden: niet laten openstaan,
        // anders houdt deze verbinding een latere wipeOrigin tegen.
        if (settled) {
          db.close()
          return
        }
        settled = true
        if (gen !== generation) {
          db.close()
          reject(new RecentError('opslag-mislukt'))
          return
        }
        // Een ander tabblad of wipeOrigin wil de database verwijderen of upgraden: meteen
        // loslaten, zodat het wissen in de modus `shared` niet geblokkeerd raakt (ADR-0007).
        db.onversionchange = () => {
          db.close()
          if (current === db) {
            current = null
            dbPromise = null
          }
        }
        db.onclose = () => {
          if (current === db) {
            current = null
            dbPromise = null
          }
        }
        current = db
        resolve(db)
      }
      req.onerror = () => fail(safeErrorName(req.error))
      // We wachten niet eindeloos op een ander tabblad: de lijst is een gemak, geen voorwaarde.
      req.onblocked = () => fail('Blocked')
    })
    dbPromise = p
    p.catch(() => {
      if (dbPromise === p) dbPromise = null
    })
    return p
  }

  /** Vertaalt elke fout naar een RecentError zonder de oorspronkelijke boodschap mee te nemen. */
  async function run<T>(op: Exclude<RecentLogOp, 'open'>, fn: (db: IDBDatabase) => Promise<T>, fallback: T): Promise<T> {
    let db: IDBDatabase
    try {
      db = await connect()
    } catch (e) {
      if (isShared()) return fallback
      throw e
    }
    // Vlak voor de transactie opnieuw: de modus kan tijdens het openen naar `shared` gegaan zijn.
    if (isShared()) {
      release()
      return fallback
    }
    try {
      return await fn(db)
    } catch (e) {
      // Een transactie die afbrak omdat we bij een wissel naar `shared` loslieten, is geen fout.
      if (isShared()) return fallback
      if (e instanceof RecentError) throw e
      log(op, safeErrorName(e))
      throw new RecentError('opslag-mislukt')
    }
  }

  return {
    async add(input) {
      if (typeof input !== 'object' || input === null) throw new RecentError('ongeldige-invoer')
      const { kind, key } = input as { kind?: unknown; key?: unknown }
      if (kind !== 'indexeddb' || typeof key !== 'string' || !UUID_PATTERN.test(key)) {
        throw new RecentError('ongeldige-invoer')
      }
      if (isShared()) return release()
      let at: string
      try {
        at = now().toISOString()
      } catch {
        throw new RecentError('ongeldige-invoer')
      }
      // Alleen deze zes velden, opgebouwd uit gevalideerde waarden: extra velden in `input`
      // (bv. een titel via een cast) komen nooit in de database (spec §5.3).
      const record: StoredRecentRef = { id: recordId(app, 'indexeddb', key), v: RECORD_VERSION, app, kind: 'indexeddb', key, at }
      await run(
        'add',
        (db) =>
          transact<void>(db, 'readwrite', (store) => {
            store.put(record)
            // Snoeien in dezelfde transactie: er staat nooit, ook niet even, een elfde verwijzing.
            const all = store.index(APP_INDEX).getAll(app)
            all.onsuccess = () => {
              const rows = (all.result as unknown[])
                .filter((r): r is { id: string; at: string } => {
                  const o = r as { id?: unknown; at?: unknown } | null
                  return typeof o?.id === 'string' && typeof o.at === 'string'
                })
                .sort(newestFirst)
              for (const r of rows.slice(RECENT_MAX_PER_APP)) store.delete(r.id)
            }
          }),
        undefined,
      )
    },

    async list() {
      if (isShared()) {
        release()
        return []
      }
      return run(
        'list',
        (db) =>
          transact<RecentRef[]>(db, 'readonly', (store, result) => {
            const req = store.index(APP_INDEX).getAll(app)
            req.onsuccess = () => {
              const refs: RecentRef[] = []
              for (const raw of req.result as unknown[]) {
                const ref = toRef(raw, app)
                if (ref) refs.push(ref)
              }
              result(refs.sort(newestFirst))
            }
          }),
        [],
      )
    },

    async remove(id) {
      if (typeof id !== 'string') throw new RecentError('ongeldige-invoer')
      if (isShared()) return release()
      // Een id van een andere app of een onzinnige waarde: niets te doen, en geen fout (§4.4).
      if (id.length > MAX_ID_LENGTH || !id.startsWith(`${app}:`)) return
      await run(
        'remove',
        (db) =>
          transact<void>(db, 'readwrite', (store) => {
            // Eerst nagaan dat het record echt van deze app is: de module schrijft alleen eigen records.
            const req = store.get(id)
            req.onsuccess = () => {
              const r = req.result as { app?: unknown } | undefined
              if (r && typeof r === 'object' && r.app === app) store.delete(id)
            }
          }),
        undefined,
      )
    },

    async clear() {
      if (isShared()) return release()
      await run(
        'clear',
        (db) =>
          transact<void>(db, 'readwrite', (store) => {
            // Via de index: ook ongeldige records van deze app gaan weg, die van andere apps niet.
            const req = store.index(APP_INDEX).openCursor(app)
            req.onsuccess = () => {
              const cursor = req.result
              if (!cursor) return
              cursor.delete()
              cursor.continue()
            }
          }),
        undefined,
      )
    },

    close() {
      release()
    },
  }
}
