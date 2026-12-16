/*
 * Eén document bewaren in de lokale opslag, zonder ooit stil iets te overschrijven (#11, #12,
 * ADR-0006; #172 verhuisd uit Gezinsplan, usePlanStore.ts).
 *
 * Wat hier staat, is het generieke deel van de autosave: de etag, de meta `current`, de
 * herkomstvlag `encryptedOrigin`, één bewerking tegelijk, conflictdetectie en wissen. Wat een
 * document is (het model, undo, serialiseren) blijft in de app. Zo hoeft een tweede app
 * (het Signaleringsplan, B-58) deze volgorde niet te kopiëren, met het risico dat een kopie een
 * conflict tussen tabbladen mist.
 *
 * Geen React: de app roept dit aan vanuit haar hook en zet zelf haar state.
 */
import { isCryptoError, isFormatError, safeErrorName } from '@binnenzak/core'
import { ConflictError } from './errors'
import type { DocumentRef, LocalStore, OpenResult } from './types'

/** Meta-sleutel: het id van het document dat nu "het" document van de app is. */
export const CURRENT_KEY = 'current'

/**
 * Meta-sleutel: het id van het document dat uit een versleuteld bestand kwam (#12, versleuteling
 * §4.1). Waarom bewaard en niet alleen in het geheugen: na herladen, in een nieuw tabblad of na
 * een herstart staat het document nog in de opslag. Zonder deze vlag zou "Bewaren als bestand"
 * het dan zonder waarschuwing als klare tekst wegschrijven. De waarde is alleen het document-id,
 * dat al zichtbare metadata is (meta `current`): geen inhoud.
 * Waarom het id en geen boolean: zo hoort de vlag aantoonbaar bij één document en kan ze nooit
 * op een ander document blijven hangen.
 */
export const ENCRYPTED_ORIGIN_KEY = 'encryptedOrigin'

/** Een vaste bewerking, nooit inhoud of een id (ADR-0001). */
export type DocumentPersistenceLogOp = 'herkomst-lezen'

export interface DocumentPersistenceOptions {
  store: LocalStore
  /** Naam van het record (bv. `gezinsplan`). Geen inhoud. */
  recordName: string
  /** Alleen een vaste bewerking en een foutcode (zie `safeErrorCode`), nooit een melding. */
  log?: (op: DocumentPersistenceLogOp, code: string) => void
}

export interface SaveTarget {
  /** Het id van het document (het envelop-id). */
  id: string
  /** Het document-id als het uit een versleuteld bestand kwam, anders undefined. */
  origin: string | undefined
}

export interface DocumentPersistence {
  /**
   * Bewaart één keer. Hetzelfde document: `save` met `ifMatch`, of `saveAtomic` met de meta als de
   * herkomst veranderde. Een ander document (of het eerste): `saveAtomic` die het nieuwe record
   * aanmaakt, `current` verzet (alleen als `current` nog wijst naar wat deze instantie het laatst
   * zag) en het vorige record verwijdert, in één transactie.
   * Een ConflictError stopt de wachtrij voor deze sessie (zie `stopped`) en gaat door.
   */
  save(text: string, target: SaveTarget): Promise<DocumentRef>
  /**
   * Zet een bewaring in de wachtrij: één bewerking tegelijk. Een taak die nog niet gestart is,
   * wordt vervangen door de nieuwste, zodat er nooit een oudere versie na een nieuwere landt.
   * Na een conflict draait er niets meer tot `reset`.
   */
  schedule(task: () => Promise<void>): void
  /** Resolve als de wachtrij leeg is. */
  flush(): Promise<void>
  /**
   * Leest de herkomstvlag voor het document `id`. Fail-closed: bij een leesfout geldt het document
   * als versleuteld. Waarom: niet weten of het document uit een versleuteld bestand kwam, mag nooit
   * een stille klare kopie geven. In het slechtste geval vraagt de app eens te veel om
   * bevestiging; de gebruiker kan dan nog bewust een klare kopie maken.
   */
  readOrigin(id: string): Promise<string | undefined>
  /** Opent het record `id` (alleen lezen; `adopt` maakt het het huidige). */
  openStored(id: string): Promise<OpenResult>
  /** Dit record (of geen) is nu het bewaarde document, met deze herkomst. */
  adopt(ref: DocumentRef | null, origin: string | undefined): void
  /** Het record van het huidige document, met de etag van de laatste open of save. */
  current(): DocumentRef | null
  /** Stopte een conflict de wachtrij? */
  stopped(): boolean
  /** Vergeet het huidige document, de wachtende bewaring en een conflict (na wissen). */
  reset(): void
  /**
   * Wist de hele opslag, na een bewaring die nog loopt (anders schreef die het document terug).
   * Een NotSupportedError wordt ingeslikt: dan heeft deze browser geen IndexedDB, en kan daar ook
   * niets staan. Elke andere fout gaat door, zodat de app nooit een vals "alles gewist" meldt op
   * een gedeeld toestel (ADR-0007). Roept eerst `reset` aan.
   */
  clear(): Promise<void>
}

/**
 * Een foutcode zonder inhoud: de vaste code van een FormatError of CryptoError, anders de naam uit
 * de allowlist van `safeErrorName`. Zo blijft de diagnose even bruikbaar als in de app (errorName).
 */
export function safeErrorCode(error: unknown): string {
  return isFormatError(error) || isCryptoError(error) ? error.code : safeErrorName(error)
}

export function createDocumentPersistence({ store, recordName, log = () => {} }: DocumentPersistenceOptions): DocumentPersistence {
  let currentRef: DocumentRef | null = null
  /** Wat de meta ENCRYPTED_ORIGIN_KEY nu bevat, zodat een save ze alleen herschrijft bij een wijziging. */
  let persistedOrigin: string | undefined
  let queue: Promise<void> = Promise.resolve()
  let pending: (() => Promise<void>) | null = null
  let isStopped = false

  const reset = () => {
    pending = null
    currentRef = null
    persistedOrigin = undefined
    isStopped = false
  }

  return {
    async save(text, { id, origin }) {
      const cur = currentRef
      try {
        let ref: DocumentRef
        if (cur && cur.id === id) {
          // De herkomstvlag gaat in dezelfde transactie als het document: er is nooit een bewaard
          // document uit een versleuteld bestand zonder vlag (#12, §4.1).
          ref =
            origin === persistedOrigin
              ? await store.save(text, { ref: cur, ifMatch: cur.etag })
              : await store.saveAtomic(text, { ref: cur, ifMatch: cur.etag }, { meta: { [ENCRYPTED_ORIGIN_KEY]: origin } })
        } else {
          // Een ander document (bestand geopend, nieuw document, of de eerste save): het nieuwe
          // record aanmaken, `current` verzetten en het vorige verwijderen, in één transactie. Zo
          // blijven er geen verborgen kopieën van persoonsgegevens achter, en is er nooit een
          // moment zonder bewaard document.
          // Waarom `metaEquals` op `current`: alleen verzetten als `current` nog wijst naar wat deze
          // instantie het laatst zag (of nog afwezig is). Anders zou een tweede tabblad stil zijn
          // document als `current` zetten en dat van het eerste als onbereikbaar wees-record
          // achterlaten. Het vorige record alleen verwijderen als het er nog onveranderd staat
          // (etag; een verdwenen record is ook een conflict). Bij een conflict beslist de
          // gebruiker na herladen (ADR-0006).
          ref = await store.saveAtomic(
            text,
            { id, name: recordName },
            {
              meta: { [CURRENT_KEY]: id, [ENCRYPTED_ORIGIN_KEY]: origin },
              metaEquals: { [CURRENT_KEY]: cur?.id },
              remove: cur ? [{ id: cur.id, etag: cur.etag }] : [],
            },
          )
        }
        currentRef = ref
        persistedOrigin = origin
        return ref
      } catch (error) {
        if (error instanceof ConflictError) {
          // Een ander tabblad bewaarde dit document (of verving het). Overschrijven zou zijn werk
          // wissen; zelf samenvoegen doen we niet (ADR-0006). Herladen beslist de gebruiker.
          isStopped = true
          pending = null
        }
        throw error
      }
    },

    schedule(task) {
      const queued = pending !== null
      pending = task
      // Een taak die nog niet gestart is, neemt de nieuwste.
      if (queued) return
      queue = queue.then(async () => {
        const next = pending
        pending = null
        if (next && !isStopped) await next()
      })
    },

    flush: () => queue,

    async readOrigin(id) {
      try {
        const v = await store.getMeta(ENCRYPTED_ORIGIN_KEY)
        return typeof v === 'string' ? v : undefined
      } catch (error) {
        // Alleen een vaste bewerking en een code, nooit de melding (ADR-0001).
        log('herkomst-lezen', safeErrorCode(error))
        return id
      }
    },

    openStored: (id) => store.open({ connector: 'indexeddb', id, name: recordName, etag: '' }),

    adopt(ref, origin) {
      currentRef = ref
      persistedOrigin = origin
    },

    current: () => currentRef,
    stopped: () => isStopped,
    reset,

    async clear() {
      reset()
      const run = queue.then(() => store.clear())
      queue = run.catch(() => {})
      await run.catch((error: unknown) => {
        if (safeErrorName(error) !== 'NotSupportedError') throw error
      })
    },
  }
}
