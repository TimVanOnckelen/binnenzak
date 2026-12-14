/*
 * Versleutelde lokale opslag (#12, laag 1 en 2, spec docs/specs/versleuteling.md §3.3 en §3.5).
 *
 * Een wrapper rond een LocalStore (de IndexedDB-connector) die elke tekst van een document of
 * back-up versleutelt met de DEK, en ontsleutelt bij het lezen. De IndexedDB-connector zelf kent
 * geen sleutels en blijft ongewijzigd (op replaceTexts na).
 *
 * Waarom hier en niet in @binnenzak/core, zoals spec §3.5 zegt: deze wrapper implementeert
 * LocalStore en gebruikt de fouten van de connectors (ConflictError, NotFoundError). Die
 * pakketten hangen al af van core; core laten afhangen van de connectors gaf een kring. De
 * cryptografie zelf (recordCrypto, keystore) staat wel in core.
 *
 * Waarom eerst versleutelen en dan schrijven: WebCrypto is asynchroon, en een
 * IndexedDB-transactie sluit zodra er geen verzoek meer loopt. De connector krijgt dus altijd al
 * versleutelde tekst, en zijn etag-logica van #11 blijft werken.
 *
 * Wat onversleuteld blijft: de meta (`current`, `migratedFromLocalStorage`, `encryptedV1`) en de
 * naam van een record (`gezinsplan`). Dat zijn alleen ID's en vlaggen, geen inhoud (§3.5).
 *
 * Regels die boven alles gaan (gegevensverlies):
 * 1. Niets lezen of schrijven vóór de sleutel er is en de migratie klaar is (`ready`).
 * 2. De eerste start na de update versleutelt alle records van #11 in één transactie
 *    (replaceTexts), met de vlag `encryptedV1` erbij. Een conflict met een ander tabblad: opnieuw
 *    lezen en proberen, hoogstens 3 keer.
 * 3. Een record dat niet te ontsleutelen is, wordt nooit verwijderd of overschreven.
 * 4. Een onversleuteld record na de vlag (bv. van een oud tabblad dat nog openstond) wordt
 *    versleuteld naar de back-ups verplaatst en verschijnt niet als plan (§3.5).
 *
 * Privacy (ADR-0001): fouten zijn een ConnectorError met alleen een naam, of een CryptoError met
 * alleen een code. Nooit inhoud, sleutels of IV's.
 */
import {
  CryptoError,
  decryptRecord,
  encryptRecord,
  isEncryptedRecord,
  recordAadForBackup,
  recordAadForDocument,
  requireSubtle,
  type DataKeySource,
} from '@binnenzak/core'
import { ConflictError, NotFoundError } from './errors'
import type { AtomicExtra, BackupRecord, LocalStore, ReplaceTextsInput, SaveOptions } from './types'

/** Meta-vlag: alle records zijn versleuteld (§3.5). */
export const ENCRYPTED_FLAG = 'encryptedV1'
/** Reden van een back-up die onversleuteld binnenkwam na de vlag. Een code, nooit inhoud. */
export const UNENCRYPTED_REASON = 'onversleuteld'
/** §3.5: hoogstens 3 pogingen bij een conflict, daarna `herversleutelen-mislukt`. */
export const MAX_REENCRYPT_ATTEMPTS = 3

export interface EncryptedStoreOptions {
  app: string
  keys: DataKeySource
}

const isConflict = (e: unknown) => e instanceof ConflictError || e instanceof NotFoundError

export function createEncryptedStore(inner: LocalStore, opts: EncryptedStoreOptions): LocalStore {
  const docAad = (id: string) => recordAadForDocument(opts.app, id)
  const backupAad = recordAadForBackup(opts.app)
  let readyPromise: Promise<CryptoKey> | null = null

  /** Klare tekst van een bewaard record, met de sleutel; gooit als het niet te ontsleutelen is. */
  async function plainOf(key: CryptoKey, stored: string, aad: string): Promise<string> {
    if (!isEncryptedRecord(stored)) return stored
    try {
      return await decryptRecord(key, stored, aad)
    } catch {
      // Een record van een andere sleutel: die is weg. Nooit iets verwijderen (regel 3).
      throw new CryptoError('sleutel-kwijt')
    }
  }

  /**
   * Regel 2: alle documenten en back-ups opnieuw versleutelen in één transactie. `from` is de
   * sleutel waarmee bestaande versleutelde records geopend worden (bij de eerste start dezelfde
   * als `to`). Gebruikt `guard` om te voorkomen dat twee tabbladen het allebei doen.
   */
  async function reencryptAll(from: CryptoKey, to: CryptoKey, guard: Pick<ReplaceTextsInput, 'metaAbsent' | 'metaEquals'>, meta: Record<string, unknown>, done: () => Promise<boolean>): Promise<void> {
    for (let attempt = 1; attempt <= MAX_REENCRYPT_ATTEMPTS; attempt++) {
      if (await done()) return
      try {
        const refs = await inner.list()
        const docs: ReplaceTextsInput['docs'] = []
        for (const ref of refs) {
          const r = await inner.open(ref)
          const plain = await plainOf(from, r.text, docAad(r.ref.id))
          docs.push({ id: r.ref.id, etag: r.ref.etag, text: await encryptRecord(to, plain, docAad(r.ref.id)) })
        }
        const backups: ReplaceTextsInput['backups'] = []
        for (const b of await inner.listBackups()) {
          const plain = await plainOf(from, b.text, backupAad)
          backups.push({ id: b.id, text: await encryptRecord(to, plain, backupAad) })
        }
        await inner.replaceTexts({ docs, backups, meta, ...guard })
        return
      } catch (e) {
        // Een ander tabblad wijzigde iets tussen lezen en schrijven: opnieuw lezen.
        if (!isConflict(e)) throw e
      }
    }
    if (await done()) return
    throw new CryptoError('herversleutelen-mislukt')
  }

  async function init(): Promise<CryptoKey> {
    // Zonder WebCrypto: niets lokaal bewaren, ook niet onversleuteld (§6 `geen-webcrypto`).
    requireSubtle()
    const flag = await inner.getMeta(ENCRYPTED_FLAG)
    let key = await opts.keys.load(false)
    if (!key) {
      // Versleutelde records zonder sleutel: onherroepelijk. Nooit een nieuwe sleutel maken die
      // dan de oude records "overschrijft" (§3.3 `sleutel-kwijt`).
      if (flag || (await hasEncryptedRecords())) throw new CryptoError('sleutel-kwijt')
      key = await opts.keys.load(true)
      if (!key) throw new CryptoError('sleutel-kwijt')
    }
    if (!flag) {
      const k = key
      await reencryptAll(k, k, { metaAbsent: [ENCRYPTED_FLAG] }, { [ENCRYPTED_FLAG]: true }, async () => !!(await inner.getMeta(ENCRYPTED_FLAG)))
    }
    return key
  }

  async function hasEncryptedRecords(): Promise<boolean> {
    for (const ref of await inner.list()) if (isEncryptedRecord((await inner.open(ref)).text)) return true
    return (await inner.listBackups()).some((b) => isEncryptedRecord(b.text))
  }

  /** Regel 1. Eén init per wrapper; faalt ze, dan probeert de volgende oproep opnieuw. */
  function ready(): Promise<CryptoKey> {
    if (readyPromise) return readyPromise
    const p = init()
    readyPromise = p
    p.catch(() => {
      if (readyPromise === p) readyPromise = null
    })
    return p
  }

  const encryptBackups = async (key: CryptoKey, extra: AtomicExtra): Promise<AtomicExtra> => ({
    ...extra,
    backups: extra.backups && (await Promise.all(extra.backups.map(async (b) => ({ ...b, text: await encryptRecord(key, b.text, backupAad) })))),
  })

  /** Het id waaronder een save schrijft: nodig vóór het schrijven, voor de AAD. */
  const idFor = (o: SaveOptions) => o.ref?.id ?? o.id ?? crypto.randomUUID()

  const store: LocalStore = {
    get id() {
      return inner.id
    },
    capabilities: () => inner.capabilities(),

    async list() {
      await ready()
      return inner.list()
    },

    async open(ref) {
      const key = await ready()
      const r = await inner.open(ref)
      if (isEncryptedRecord(r.text)) return { ref: r.ref, text: await plainOf(key, r.text, docAad(r.ref.id)) }
      // Regel 4: onversleuteld na de vlag. Versleuteld naar de back-ups, in één transactie, en
      // voor de app is het document er niet (zoals een onleesbaar record van #11).
      await inner.commit({
        remove: [{ id: r.ref.id, etag: r.ref.etag }],
        backups: [{ text: await encryptRecord(key, r.text, backupAad), reason: UNENCRYPTED_REASON }],
      })
      throw new NotFoundError()
    },

    async save(text, o = {}) {
      const key = await ready()
      const id = idFor(o)
      return inner.save(await encryptRecord(key, text, docAad(id)), { ...o, id })
    },

    async saveAtomic(text, o, extra) {
      const key = await ready()
      const id = idFor(o)
      return inner.saveAtomic(await encryptRecord(key, text, docAad(id)), { ...o, id }, await encryptBackups(key, extra))
    },

    async commit(extra) {
      const key = await ready()
      return inner.commit(await encryptBackups(key, extra))
    },

    async moveToBackup(ref, reason, clearMeta = []) {
      const key = await ready()
      const r = await inner.open(ref)
      // De AAD van een document hangt aan zijn id; een back-up heeft er geen. Daarom opnieuw
      // versleutelen met de AAD van een back-up. Niet te ontsleutelen: ongewijzigd bewaren.
      let text = r.text
      try {
        text = await encryptRecord(key, await plainOf(key, r.text, docAad(r.ref.id)), backupAad)
      } catch {
        // Regel 3: niets verloren laten gaan; de ruwe tekst gaat mee.
      }
      const before = new Set((await inner.listBackups()).map((b) => b.id))
      await inner.commit({
        remove: [{ id: r.ref.id, etag: r.ref.etag }],
        backups: [{ text, reason }],
        meta: Object.fromEntries(clearMeta.map((k) => [k, undefined])),
      })
      const added = (await inner.listBackups()).map((b) => b.id).filter((id) => !before.has(id))
      return added.length ? Math.max(...added) : -1
    },

    async listBackups(): Promise<BackupRecord[]> {
      const key = await ready()
      return Promise.all(
        (await inner.listBackups()).map(async (b) => {
          if (!isEncryptedRecord(b.text)) return b
          try {
            return { ...b, text: await decryptRecord(key, b.text, backupAad) }
          } catch {
            // Niet te openen: tonen zoals ze is, zodat de gebruiker ze kan bewaren of verwijderen.
            // Nooit stil laten verdwijnen of verbergen (ADR-0001, ADR-0007).
            return b
          }
        }),
      )
    },

    async deleteBackup(id) {
      await ready()
      return inner.deleteBackup(id)
    },

    async delete(ref) {
      await ready()
      return inner.delete(ref)
    },

    async getMeta(key) {
      await ready()
      return inner.getMeta(key)
    },

    async setMeta(entries) {
      await ready()
      return inner.setMeta(entries)
    },

    async replaceTexts(input) {
      const key = await ready()
      return inner.replaceTexts({
        ...input,
        docs: await Promise.all(input.docs.map(async (d) => ({ ...d, text: await encryptRecord(key, d.text, docAad(d.id)) }))),
        backups: await Promise.all(input.backups.map(async (b) => ({ ...b, text: await encryptRecord(key, b.text, backupAad) }))),
      })
    },

    /**
     * Wist documenten, back-ups en meta, ook zonder sleutel (zo werkt "Opnieuw beginnen" bij
     * `sleutel-kwijt`). De sleutel zelf blijft: een ander open tabblad gebruikt ze nog, en zonder
     * inhoud beschermt of verraadt ze niets. De volgende oproep begint opnieuw bij `ready`.
     */
    async clear() {
      readyPromise = null
      await inner.clear()
    },

    close() {
      inner.close()
    },
  }
  return store
}
