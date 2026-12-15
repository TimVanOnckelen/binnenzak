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
 * Wat onversleuteld blijft: de meta (`current`, `migratedFromLocalStorage`, `encryptedV1`, `dekId`,
 * `encryptedOrigin` van de app) en de naam van een record (`gezinsplan`). Dat zijn alleen ID's en vlaggen, geen inhoud (§3.5).
 *
 * Regels die boven alles gaan (gegevensverlies):
 * 1. Niets lezen of schrijven vóór de sleutel er is en de migratie klaar is (`ready`).
 * 2. De eerste start na de update versleutelt alle records van #11 in één transactie
 *    (replaceTexts), met de vlag `encryptedV1` erbij. Een conflict met een ander tabblad: opnieuw
 *    lezen en proberen, hoogstens 3 keer.
 * 3. Een record dat niet te ontsleutelen is, wordt nooit verwijderd of overschreven.
 * 4. Een onversleuteld record na de vlag (bv. van een oud tabblad dat nog openstond) wordt
 *    versleuteld naar de back-ups verplaatst en verschijnt niet als plan (§3.5).
 * 5. Elke schrijfactie met versleutelde tekst controleert in dezelfde transactie dat de meta
 *    `dekId` nog die van onze sleutel is. Waarom: zet een ander tabblad de passkey aan (nieuwe
 *    DEK), dan zou dit tabblad anders nog met de oude DEK schrijven, en is dat record na de
 *    wissel onleesbaar. Nu krijgt het een ConflictError en vraagt de app te herladen.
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
  type LoadedKey,
} from '@binnenzak/core'
import { ConflictError, NotFoundError } from './errors'
import type { AtomicExtra, BackupRecord, LocalStore, ReplaceTextsInput, SaveOptions } from './types'

/** Meta-vlag: alle records zijn versleuteld (§3.5). */
export const ENCRYPTED_FLAG = 'encryptedV1'
/** Meta: het id van de DEK waarmee de records versleuteld zijn (geen sleutelmateriaal). */
export const DEK_ID_KEY = 'dekId'
/** Reden van een back-up die onversleuteld binnenkwam na de vlag. Een code, nooit inhoud. */
export const UNENCRYPTED_REASON = 'onversleuteld'
/** §3.5: hoogstens 3 pogingen bij een conflict, daarna `herversleutelen-mislukt`. */
export const MAX_REENCRYPT_ATTEMPTS = 3

export interface EncryptedStoreOptions {
  app: string
  keys: DataKeySource
}

const isConflict = (e: unknown) => e instanceof ConflictError || e instanceof NotFoundError

/** De versleutelde opslag, plus de wissel van DEK (passkey aanzetten, §3.3 stap 5). */
export interface EncryptedLocalStore extends LocalStore {
  /**
   * Versleutelt alle records opnieuw met `to`, in één transactie, alleen als de records nog op
   * onze huidige DEK staan. Daarna werkt deze opslag met `to`. Gooit `herversleutelen-mislukt`
   * na 3 conflicten; dan is er niets veranderd.
   */
  rekey(to: LoadedKey): Promise<void>
  /** De meta `dekId`, zonder sleutel en zonder migratie (voor het ontgrendelscherm). */
  recordsDekId(): Promise<string | undefined>
}

export function createEncryptedStore(inner: LocalStore, opts: EncryptedStoreOptions): EncryptedLocalStore {
  const docAad = (id: string) => recordAadForDocument(opts.app, id)
  const backupAad = recordAadForBackup(opts.app)
  let readyPromise: Promise<LoadedKey> | null = null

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
          let plain: string
          try {
            plain = await plainOf(from, b.text, backupAad)
          } catch (e) {
            // Een back-up die al onleesbaar was (andere sleutel, gewijzigd): ongewijzigd laten
            // staan en verder. Waarom niet falen: dan lukt het aanzetten van de passkey nooit
            // meer door één kopie die niemand kan openen. Waarom niet weglaten: replaceTexts
            // weigert een back-up minder, en regel 3 zegt "nooit iets verwijderen"; listBackups
            // toont ze verder als ciphertext (§11 punt 4). Een onleesbaar document blijft wel een
            // fout (hierboven): dat is het plan zelf, en de gebruiker moet het merken.
            if (!(e instanceof CryptoError) || e.code !== 'sleutel-kwijt') throw e
            backups.push({ id: b.id, text: b.text })
            continue
          }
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

  const metaDekId = async (): Promise<string | undefined> => {
    const v = await inner.getMeta(DEK_ID_KEY)
    return typeof v === 'string' ? v : undefined
  }

  async function init(): Promise<LoadedKey> {
    // Zonder WebCrypto: niets lokaal bewaren, ook niet onversleuteld (§6 `geen-webcrypto`).
    requireSubtle()
    const flag = await inner.getMeta(ENCRYPTED_FLAG)
    const recordsDekId = flag ? await metaDekId() : undefined
    let loaded = await opts.keys.load(false, recordsDekId)
    if (!loaded) {
      // Versleutelde records zonder sleutel: onherroepelijk. Nooit een nieuwe sleutel maken die
      // dan de oude records "overschrijft" (§3.3 `sleutel-kwijt`).
      if (flag || (await hasEncryptedRecords())) throw new CryptoError('sleutel-kwijt')
      loaded = await opts.keys.load(true)
      if (!loaded) throw new CryptoError('sleutel-kwijt')
    }
    if (!flag) {
      const k = loaded
      await reencryptAll(
        k.key,
        k.key,
        { metaAbsent: [ENCRYPTED_FLAG] },
        { [ENCRYPTED_FLAG]: true, [DEK_ID_KEY]: k.dekId },
        async () => !!(await inner.getMeta(ENCRYPTED_FLAG)),
      )
      // Een ander tabblad migreerde tegelijk: dan moet het dezelfde DEK zijn (add, keystore.ts).
      if ((await metaDekId()) !== k.dekId) throw new CryptoError('sleutel-kwijt')
    } else if (recordsDekId !== loaded.dekId) {
      // De records staan op een andere DEK dan de bewaarde: die is weg.
      throw new CryptoError('sleutel-kwijt')
    }
    return loaded
  }

  async function hasEncryptedRecords(): Promise<boolean> {
    for (const ref of await inner.list()) if (isEncryptedRecord((await inner.open(ref)).text)) return true
    return (await inner.listBackups()).some((b) => isEncryptedRecord(b.text))
  }

  /** Regel 1. Eén init per wrapper; faalt ze, dan probeert de volgende oproep opnieuw. */
  function ready(): Promise<LoadedKey> {
    if (readyPromise) return readyPromise
    const p = init()
    readyPromise = p
    p.catch(() => {
      if (readyPromise === p) readyPromise = null
    })
    return p
  }

  /** Regel 5: versleutelde back-ups, en de controle op de `dekId` in dezelfde transactie. */
  const guarded = async (k: LoadedKey, extra: AtomicExtra): Promise<AtomicExtra> => ({
    ...extra,
    metaEquals: { ...extra.metaEquals, [DEK_ID_KEY]: k.dekId },
    backups: extra.backups && (await Promise.all(extra.backups.map(async (b) => ({ ...b, text: await encryptRecord(k.key, b.text, backupAad) })))),
  })

  /** Het id waaronder een save schrijft: nodig vóór het schrijven, voor de AAD. */
  const idFor = (o: SaveOptions) => o.ref?.id ?? o.id ?? crypto.randomUUID()

  const store: EncryptedLocalStore = {
    get id() {
      return inner.id
    },
    capabilities: () => inner.capabilities(),
    onBackupsTrimmed: (listener) => inner.onBackupsTrimmed(listener),

    async list() {
      await ready()
      return inner.list()
    },

    async open(ref) {
      const k = await ready()
      const r = await inner.open(ref)
      if (isEncryptedRecord(r.text)) return { ref: r.ref, text: await plainOf(k.key, r.text, docAad(r.ref.id)) }
      // Regel 4: onversleuteld na de vlag. Versleuteld naar de back-ups, in één transactie, en
      // voor de app is het document er niet (zoals een onleesbaar record van #11).
      await inner.commit(await guarded(k, {
        remove: [{ id: r.ref.id, etag: r.ref.etag }],
        backups: [{ text: r.text, reason: UNENCRYPTED_REASON }],
      }))
      throw new NotFoundError()
    },

    // Waarom saveAtomic en niet save: alleen zo kan de controle op `dekId` (regel 5) in dezelfde
    // transactie. Voor de oproeper is het gedrag gelijk aan save.
    async save(text, o = {}) {
      const k = await ready()
      const id = idFor(o)
      return inner.saveAtomic(await encryptRecord(k.key, text, docAad(id)), { ...o, id }, await guarded(k, {}))
    },

    async saveAtomic(text, o, extra) {
      const k = await ready()
      const id = idFor(o)
      return inner.saveAtomic(await encryptRecord(k.key, text, docAad(id)), { ...o, id }, await guarded(k, extra))
    },

    async commit(extra) {
      const k = await ready()
      return inner.commit(await guarded(k, extra))
    },

    async moveToBackup(ref, reason, clearMeta = []) {
      const k = await ready()
      const key = k.key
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
        meta: Object.fromEntries(clearMeta.map((m) => [m, undefined])),
        metaEquals: { [DEK_ID_KEY]: k.dekId },
      })
      const added = (await inner.listBackups()).map((b) => b.id).filter((id) => !before.has(id))
      return added.length ? Math.max(...added) : -1
    },

    async listBackups(): Promise<BackupRecord[]> {
      const { key } = await ready()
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
      const { key, dekId } = await ready()
      return inner.replaceTexts({
        ...input,
        metaEquals: { ...input.metaEquals, [DEK_ID_KEY]: dekId },
        docs: await Promise.all(input.docs.map(async (d) => ({ ...d, text: await encryptRecord(key, d.text, docAad(d.id)) }))),
        backups: await Promise.all(input.backups.map(async (b) => ({ ...b, text: await encryptRecord(key, b.text, backupAad) }))),
      })
    },

    async rekey(to) {
      const from = await ready()
      if (from.dekId === to.dekId) return
      // Alleen als de records nog op onze DEK staan; anders deed een ander tabblad al iets.
      await reencryptAll(from.key, to.key, { metaEquals: { [DEK_ID_KEY]: from.dekId } }, { [DEK_ID_KEY]: to.dekId }, async () => (await metaDekId()) === to.dekId)
      readyPromise = Promise.resolve(to)
    },

    recordsDekId: metaDekId,

    /**
     * Wist documenten, back-ups en meta, ook zonder sleutel (zo werkt "Opnieuw beginnen" bij
     * `sleutel-kwijt`), en daarna de sleutel zelf (spec §3.3, §11 punt 13). Waarom de sleutel
     * mee: verwijderde records blijven als restant op schijf tot de browser compacteert; zonder
     * sleutel zijn die restanten niet meer te ontsleutelen. Een ander open tabblad met de oude
     * sleutel in het geheugen kan daarna niet meer schrijven: regel 5 (meta `dekId` is weg).
     * Waarom eerst de records: faalt het wissen, dan blijven ze leesbaar voor de gebruiker en
     * meldt de app "wissen mislukt"; nooit records zonder sleutel door een halve wis.
     * De volgende oproep begint opnieuw bij `ready`, met een nieuwe DEK.
     */
    async clear() {
      readyPromise = null
      await inner.clear()
      await opts.keys.forget?.()
    },

    close() {
      inner.close()
    },
  }
  return store
}
