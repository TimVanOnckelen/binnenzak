/*
 * De sleutelopslag van laag 1 en 2 (spec docs/specs/versleuteling.md §3.2 en §3.3).
 *
 * Een aparte IndexedDB-database `binnenzak-<app>-sleutels`, versie 1, met één store `keys`.
 * Waarom apart van `binnenzak-<app>`: de opslag-connector blijft generiek en kent geen
 * sleutels, en `clear()` van de connector kan de sleutel niet per ongeluk mee wissen terwijl er
 * nog records zijn (dan zouden die records onleesbaar worden).
 *
 * Regels die boven alles gaan:
 * - Aanmaken is atomair met `add` (nooit `put`): starten twee tabbladen tegelijk, dan faalt één
 *   `add` met ConstraintError en gebruikt dat tabblad de sleutel van het andere. Anders zouden
 *   twee tabbladen met twee sleutels schrijven, en is de helft van de gegevens verloren.
 * - Een sleutelrecord bevat nooit namen, e-mailadressen of inhoud.
 * - Fouten van de browser gaan door met alleen hun naam (KeyStoreError), nooit de boodschap.
 */
import { CryptoError } from './errors'
import { generateDataKey } from './recordCrypto'

export const keyDatabaseName = (app: string): string => `binnenzak-${app}-sleutels`

const DB_VERSION = 1
const KEYS = 'keys'

export type KeyId = 'dek' | 'dek-nieuw'

export interface DeviceKeyRecord {
  id: KeyId
  v: 1
  /**
   * Willekeurig id van deze DEK (geen sleutelmateriaal). De meta `dekId` van de records zegt met
   * welke DEK ze versleuteld zijn. Waarom: zo weet een herstart na een onderbreking zeker welke
   * sleutel geldt (§3.3), ook zonder records, en kan een tabblad met een oude sleutel niet meer
   * schrijven na een wissel (metaEquals in encrypted.ts).
   */
  dekId: string
  mode: 'toestel'
  /** De DEK zelf, niet-exporteerbaar. */
  key: CryptoKey
  createdAt: string
}

export interface PasskeyKeyRecord {
  id: KeyId
  v: 1
  dekId: string
  mode: 'passkey'
  createdAt: string
  /** AES-KW(KEK, DEK): 40 bytes. */
  wrapped: ArrayBuffer
  /** base64url, zoals WebAuthn. */
  credentialId: string
  /** 32 bytes, invoer voor PRF. */
  prfSalt: ArrayBuffer
  /** 32 bytes, salt voor HKDF. */
  hkdfSalt: ArrayBuffer
}

export type KeyRecord = DeviceKeyRecord | PasskeyKeyRecord

/** Fout van de sleutelopslag: alleen een naam (zoals StorageError van de connectors). */
export class KeyStoreError extends Error {
  constructor(name: string) {
    super('De sleutelopslag gaf een fout.')
    this.name = /^[A-Za-z]{1,64}$/.test(name) ? name : 'Error'
  }
}

const toKeyStoreError = (e: unknown): Error => {
  if (e instanceof KeyStoreError || e instanceof CryptoError) return e
  const name = (e as { name?: unknown } | null)?.name
  return new KeyStoreError(typeof name === 'string' ? name : 'Error')
}

const DEK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const newDekId = (): string => crypto.randomUUID()

// Waarom geen `instanceof ArrayBuffer`: een structured clone kan een ArrayBuffer uit een andere
// realm teruggeven (gezien met fake-indexeddb onder jsdom), en dan faalt instanceof terwijl het
// toch een echte ArrayBuffer is. De tag sluit SharedArrayBuffer en views nog altijd uit, en de
// lengte blijft exact gecontroleerd.
const isBuffer = (v: unknown, length: number) =>
  Object.prototype.toString.call(v) === '[object ArrayBuffer]' && (v as ArrayBuffer).byteLength === length

/**
 * Een gelezen record controleren. Lokale opslag is minder vijandig dan een bestand, maar een
 * andere (oudere of nieuwere) versie of een kapotte opslag kan iets anders achterlaten. Een
 * onverwacht record gebruiken we nooit als sleutel.
 */
export function isKeyRecord(v: unknown): v is KeyRecord {
  if (typeof v !== 'object' || v === null) return false
  const r = v as Record<string, unknown>
  if ((r.id !== 'dek' && r.id !== 'dek-nieuw') || r.v !== 1 || typeof r.createdAt !== 'string') return false
  if (typeof r.dekId !== 'string' || !DEK_ID.test(r.dekId)) return false
  if (r.mode === 'toestel') {
    const k = r.key
    return (
      typeof CryptoKey !== 'undefined' &&
      k instanceof CryptoKey &&
      k.type === 'secret' &&
      k.algorithm.name === 'AES-GCM' &&
      (k.algorithm as AesKeyAlgorithm).length === 256 &&
      k.extractable === false
    )
  }
  if (r.mode === 'passkey') {
    return (
      isBuffer(r.wrapped, 40) &&
      typeof r.credentialId === 'string' &&
      /^[A-Za-z0-9_-]{1,1366}$/.test(r.credentialId) &&
      isBuffer(r.prfSalt, 32) &&
      isBuffer(r.hkdfSalt, 32)
    )
  }
  return false
}

export interface KeyStore {
  /** Het record, of undefined. Gooit KeyStoreError('InvalidKeyRecord') bij een onverwachte vorm. */
  get(id: KeyId): Promise<KeyRecord | undefined>
  /** Atomair aanmaken. false als er al een record met dit id is (ander tabblad, ConstraintError). */
  add(record: KeyRecord): Promise<boolean>
  /** Vervangt `dek` (passkey uitzetten, §3.3). Alleen gebruiken als er al een `dek` is. */
  replaceDek(record: KeyRecord & { id: 'dek' }): Promise<void>
  /**
   * §3.3 stap 6: `dek` verwijderen en `dek-nieuw` als `dek` bewaren, in één transactie. Is dat
   * al gebeurd (een ander tabblad deed het), dan is het geen fout: `dek` heeft dan `dekId`.
   */
  promote(dekId: string): Promise<void>
  delete(id: KeyId): Promise<void>
  close(): void
}

export interface KeyStoreOptions {
  app: string
  /** Injecteerbaar voor tests (fake-indexeddb). `null`: geen IndexedDB. */
  indexedDB?: IDBFactory | null
}

export function createKeyStore(opts: KeyStoreOptions): KeyStore {
  const name = keyDatabaseName(opts.app)
  const factory = opts.indexedDB === undefined ? (globalThis.indexedDB ?? null) : opts.indexedDB
  let dbPromise: Promise<IDBDatabase> | null = null

  function connect(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise
    const p = new Promise<IDBDatabase>((resolve, reject) => {
      if (!factory) return reject(new KeyStoreError('NotSupportedError'))
      let req: IDBOpenDBRequest
      try {
        req = factory.open(name, DB_VERSION)
      } catch (e) {
        return reject(toKeyStoreError(e))
      }
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(KEYS)) req.result.createObjectStore(KEYS, { keyPath: 'id' })
      }
      req.onsuccess = () => {
        const db = req.result
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        db.onclose = () => {
          dbPromise = null
        }
        resolve(db)
      }
      req.onerror = () => reject(toKeyStoreError(req.error))
      req.onblocked = () => reject(new KeyStoreError('BlockedError'))
    })
    dbPromise = p
    p.catch(() => {
      if (dbPromise === p) dbPromise = null
    })
    return p
  }

  /** Eén transactie; `body` werkt met callbacks (geen await), zoals in de IndexedDB-connector. */
  async function transact<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore, result: (v: T) => void, fail: (e: unknown) => void) => void): Promise<T> {
    const db = await connect()
    return new Promise<T>((resolve, reject) => {
      let failure: unknown = null
      let value: T
      let tx: IDBTransaction
      try {
        tx = db.transaction([KEYS], mode)
      } catch (e) {
        return reject(toKeyStoreError(e))
      }
      const fail = (e: unknown) => {
        if (failure === null) failure = e
        try {
          tx.abort()
        } catch {
          // Al klaar of al afgebroken.
        }
      }
      tx.oncomplete = () => (failure === null ? resolve(value) : reject(failure))
      tx.onabort = () => reject(failure ?? toKeyStoreError(tx.error ?? new KeyStoreError('AbortError')))
      tx.onerror = (ev) => {
        if (failure === null) failure = (ev.target as IDBRequest | null)?.error ?? tx.error
      }
      try {
        body(tx.objectStore(KEYS), (v) => (value = v), fail)
      } catch (e) {
        fail(e)
      }
    })
  }

  return {
    async get(id) {
      const raw = await transact<unknown>('readonly', (s, result) => {
        const r = s.get(id)
        r.onsuccess = () => result(r.result)
      })
      if (raw === undefined) return undefined
      if (!isKeyRecord(raw)) throw new KeyStoreError('InvalidKeyRecord')
      return raw
    },

    async add(record) {
      try {
        await transact<void>('readwrite', (s) => {
          s.add(record)
        })
        return true
      } catch (e) {
        // Het enige verwachte geval: een ander tabblad maakte het record net aan.
        if ((e as { name?: unknown } | null)?.name === 'ConstraintError') return false
        throw toKeyStoreError(e)
      }
    },

    async replaceDek(record) {
      await transact<void>('readwrite', (s, _r, fail) => {
        const g = s.get('dek')
        g.onsuccess = () => {
          if (g.result === undefined) return fail(new KeyStoreError('NotFoundError'))
          s.put(record)
        }
      }).catch((e: unknown) => {
        throw toKeyStoreError(e)
      })
    },

    async promote(dekId) {
      await transact<void>('readwrite', (s, _r, fail) => {
        const g = s.get('dek-nieuw')
        g.onsuccess = () => {
          const next = g.result as KeyRecord | undefined
          if (next && isKeyRecord(next) && next.dekId === dekId) {
            s.put({ ...next, id: 'dek' })
            s.delete('dek-nieuw')
            return
          }
          const cur = s.get('dek')
          cur.onsuccess = () => {
            const dek = cur.result as KeyRecord | undefined
            if (!dek || !isKeyRecord(dek) || dek.dekId !== dekId) fail(new KeyStoreError('NotFoundError'))
          }
        }
      }).catch((e: unknown) => {
        throw toKeyStoreError(e)
      })
    },

    async delete(id) {
      await transact<void>('readwrite', (s) => {
        s.delete(id)
      }).catch((e: unknown) => {
        throw toKeyStoreError(e)
      })
    },

    close() {
      const p = dbPromise
      dbPromise = null
      p?.then((db) => db.close()).catch(() => {})
    },
  }
}

/**
 * Laag 1 (§3.3, `geen-sleutel` → `open`): de DEK van dit toestel, of een nieuwe.
 * - Een `toestel`-record: die sleutel.
 * - Een `passkey`-record: `locked`, het ontgrendelscherm moet eerst de passkey vragen.
 * - Geen record en `mayCreate`: een nieuwe DEK met `add`. Faalt die omdat een ander tabblad
 *   net een sleutel aanmaakte, dan lezen we die en gebruiken we die (nooit twee sleutels).
 * - Geen record en niet `mayCreate`: `null` (de oproeper beslist, bv. `sleutel-kwijt`).
 */
export type DeviceKeyResult =
  | { kind: 'open'; key: CryptoKey; dekId: string; created: boolean }
  | { kind: 'locked'; record: PasskeyKeyRecord }
  | { kind: 'none' }

const opened = (r: KeyRecord, created: boolean): DeviceKeyResult =>
  r.mode === 'toestel' ? { kind: 'open', key: r.key, dekId: r.dekId, created } : { kind: 'locked', record: r }

export async function loadDeviceKey(keys: KeyStore, mayCreate: boolean): Promise<DeviceKeyResult> {
  const existing = await keys.get('dek')
  if (existing) return opened(existing, false)
  if (!mayCreate) return { kind: 'none' }
  const key = await generateDataKey(false)
  const record: DeviceKeyRecord = { id: 'dek', v: 1, dekId: newDekId(), mode: 'toestel', key, createdAt: new Date().toISOString() }
  if (await keys.add(record)) return opened(record, true)
  // ConstraintError: een ander tabblad was sneller. Diens sleutel gebruiken.
  const other = await keys.get('dek')
  if (!other) throw new KeyStoreError('NotFoundError')
  return opened(other, false)
}

/** Een DEK met haar id. */
export interface LoadedKey {
  key: CryptoKey
  dekId: string
}

/**
 * Waar de versleutelde opslag haar DEK haalt. Los van de sleutelopslag, zodat de passkey (laag 2)
 * een ontgrendelde sleutel kan aanreiken zonder dat de opslag dat hoeft te weten.
 */
export interface DataKeySource {
  /**
   * De DEK van de records. `recordsDekId` is de meta `dekId` (undefined vóór de eerste
   * versleuteling). `null`: er is geen sleutelrecord en `mayCreate` is false. Gooit
   * CryptoError('vergrendeld') als eerst de passkey nodig is.
   */
  load(mayCreate: boolean, recordsDekId?: string): Promise<LoadedKey | null>
  /**
   * Vergeet de DEK: in het geheugen en in de sleutelopslag (`dek` en `dek-nieuw`). Roept de
   * versleutelde opslag aan na het wissen van de records (spec §3.3, §11 punt 13). Optioneel,
   * zodat een sleutelbron in tests zonder opslag dit niet hoeft te kennen.
   */
  forget?(): Promise<void>
}

export interface KeySource extends DataKeySource {
  readonly keys: KeyStore
  /** Na ontgrendelen met de passkey (of na het aanzetten ervan): vanaf nu deze DEK. */
  setUnlocked(k: LoadedKey): void
  /** De DEK in het geheugen, als er een is. */
  current(): LoadedKey | null
  forget(): Promise<void>
}

/**
 * De sleutelbron van de app (laag 1 en 2, §3.3).
 * - Ontgrendeld (in het geheugen): die DEK.
 * - Een `dek-nieuw` waarvan de records al het dekId dragen: stap 5 van het aanzetten gebeurde,
 *   stap 6 niet. Dan eerst de passkey (`vergrendeld`); ontgrendelen voert stap 6 alsnog uit.
 *   Een ander `dek-nieuw` laten we staan: misschien is een ander tabblad net bezig met stap 4
 *   of 5. Het aanzetten ruimt een oud exemplaar zelf op.
 * - `dek` in modus `toestel`: die sleutel. In modus `passkey`: `vergrendeld`.
 * - Niets: een nieuwe toestel-DEK als `mayCreate`, anders `null`.
 */
export function createKeySource(keys: KeyStore): KeySource {
  let unlocked: LoadedKey | null = null
  return {
    keys,
    setUnlocked(k) {
      unlocked = k
    },
    current: () => unlocked,
    /*
     * Waarom de sleutel mee weg moet bij wissen (spec §1.2 punt 4, ADR-0004): verwijderde records
     * blijven als restant in de bestanden van de browser staan tot die ze compacteert. Blijft de
     * DEK staan, dan ontsleutelt wie een kopie van het profiel neemt die restanten alsnog. Zonder
     * DEK zijn ze waardeloos (of de DEK zelf als restant overblijft, is een restrisico, §1.2).
     *
     * Waarom dit veilig is met een ander open tabblad: dat tabblad heeft de oude DEK nog in het
     * geheugen, maar elke schrijfactie met ciphertext controleert in dezelfde transactie de meta
     * `dekId` (regel 5 in encrypted.ts). Na het wissen is die meta weg, dus dat tabblad krijgt
     * een ConflictError in plaats van records te schrijven die niemand nog kan openen.
     *
     * Eerst het geheugen leeg: faalt het verwijderen halverwege, dan leest de volgende `load`
     * opnieuw uit de opslag en gebruikt ze nooit een DEK die er niet meer staat.
     *
     * Gevolg in de passkey-modus (§11 punt 13): ook het passkey-record verdwijnt, dus de volgende
     * schrijfactie maakt een DEK in modus `toestel` (laag 1). Waarom we de passkey-modus niet
     * behouden: een nieuwe omhulde DEK vraagt PRF, dus een bevestiging met de passkey, en na
     * "Passkey kwijt?" is die er net niet. Daarom moet de UI vóór het wissen
     * `passkeyCredentialIds` lezen en de gebruiker zeggen dat de passkey uit gaat (ADR-0004,
     * B-04: de gekozen laag mag niet stil zakken), en daarna `forgetPasskeyCredentials` oproepen.
     */
    async forget() {
      unlocked = null
      await keys.delete('dek-nieuw')
      await keys.delete('dek')
    },
    async load(mayCreate, recordsDekId) {
      if (unlocked) return unlocked
      const pending = await keys.get('dek-nieuw')
      if (pending && recordsDekId !== undefined && pending.dekId === recordsDekId) throw new CryptoError('vergrendeld')
      const r = await loadDeviceKey(keys, mayCreate)
      if (r.kind === 'open') {
        unlocked = { key: r.key, dekId: r.dekId }
        return unlocked
      }
      if (r.kind === 'none') return null
      throw new CryptoError('vergrendeld')
    },
  }
}
