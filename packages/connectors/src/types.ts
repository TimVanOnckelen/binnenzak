/*
 * De opslag-API van binnenzak (ADR-0002 punt 3, architectuur §5.3).
 *
 * Waarom de connector tekst bewaart en geen geparst object: parsen, valideren, migreren en
 * saniteren gebeuren in @binnenzak/core en in de app. Een connector hoeft zo nooit onbetrouwbare
 * inhoud te interpreteren en blijft app-agnostisch; welke app, staat in de factory.
 */

/** Later komen daar 'onedrive' | 'sharepoint' | 'google' bij (#21–#23). */
export type ConnectorId = 'indexeddb' | 'file' | 'memory'

/** Verwijzing naar één bewaard document. Bevat nooit inhoud. */
export interface DocumentRef {
  connector: ConnectorId
  /** Sleutel binnen de connector. Voor de app: het document-id uit de envelop. */
  id: string
  /**
   * Weergavenaam (bij `file` de bestandsnaam). Kan een naam van een persoon bevatten: alleen
   * tonen, nooit loggen (ADR-0001).
   */
  name: string
  /** Versie van de inhoud op het moment van de laatste open of save. Ondoorzichtig voor de app. */
  etag: string
  updatedAt?: string
}

export interface Capabilities {
  /** `list()` werkt. */
  list: boolean
  /** `delete()` werkt. */
  delete: boolean
  /** Een verouderde `ifMatch` geeft betrouwbaar een ConflictError. */
  conflictDetection: boolean
  /** `save` met een `ref` schrijft naar dezelfde plek; anders is elke save een nieuw document. */
  overwrite: boolean
  /** Alleen `file`: true bij de File System Access API, false bij download/upload. */
  native?: boolean
}

export interface SaveOptions {
  /** Het document dat overschreven wordt. Zonder `ref`: aanmaken. */
  ref?: DocumentRef
  /**
   * De etag van de laatste open of save. Verplicht om te overschrijven: zonder `ifMatch` mag
   * `save` alleen aanmaken. Bewust geen jokerteken `*`, zodat overschrijven altijd een bewuste,
   * actuele versie vraagt.
   */
  ifMatch?: string
  /** Id bij het aanmaken. Zonder id kiest de connector er een. */
  id?: string
  /** Weergavenaam (bij `file`: de voorgestelde bestandsnaam). */
  name?: string
}

export interface OpenResult {
  ref: DocumentRef
  text: string
}

export interface StorageConnector {
  readonly id: ConnectorId
  capabilities(): Capabilities
  /** NotSupportedError als `capabilities().list` false is. */
  list(): Promise<DocumentRef[]>
  /** Zonder `ref`: de gebruiker kiest (alleen `file`). */
  open(ref?: DocumentRef): Promise<OpenResult>
  save(text: string, opts?: SaveOptions): Promise<DocumentRef>
  /** NotSupportedError als `capabilities().delete` false is. */
  delete(ref: DocumentRef): Promise<void>
}

/**
 * B-32: hoogstens zoveel lokale back-ups per toestel (over alle plannen heen). Een nieuwe
 * verdringt de oudste, en de app meldt dat (`LocalStore.onBackupsTrimmed`).
 */
export const MAX_BACKUPS = 3

/** Een kopie van een document dat de app niet kon openen (opvolgpunt #10/PR #72). */
export interface BackupRecord {
  id: number
  /** De ruwe tekst, ongewijzigd. */
  text: string
  /** Een foutcode, nooit inhoud. */
  reason: string
  at: string
}

/**
 * Wat de lokale opslag van een app (indexeddb, of memory in tests en in de gedeelde modus)
 * daarbovenop kan. Elke methode is één atomaire stap: een onderbreking laat nooit een half
 * resultaat achter.
 */
export interface LocalStore extends StorageConnector {
  getMeta(key: string): Promise<unknown>
  /** `undefined` als waarde verwijdert de sleutel. */
  setMeta(entries: Record<string, unknown>): Promise<void>
  /**
   * `save` plus meta-sleutels zetten, andere documenten verwijderen en back-ups toevoegen, in één
   * transactie. Faalt de save (bv. ConflictError), dan gebeurt er niets.
   */
  saveAtomic(text: string, opts: SaveOptions, extra: AtomicExtra): Promise<DocumentRef>
  /** Alleen `extra` (meta, verwijderen, back-ups), zonder document, in één transactie. */
  commit(extra: AtomicExtra): Promise<void>
  /** Verplaatst een document naar de back-ups (en wist de meta-sleutels in `clearMeta`), in één transactie. */
  moveToBackup(ref: DocumentRef, reason: string, clearMeta?: string[]): Promise<number>
  listBackups(): Promise<BackupRecord[]>
  /**
   * Meldt dat een geslaagde schrijfactie van déze verbinding oudere back-ups verwijderde om onder
   * MAX_BACKUPS te blijven (B-32). Alleen het aantal, nooit inhoud. Een trim in een ander tabblad
   * meldt dit tabblad niet. Geeft een functie terug die de luisteraar weer afmeldt.
   */
  onBackupsTrimmed(listener: (dropped: number) => void): () => void
  /**
   * Verwijdert één back-up. Waarom apart van `clear`: een back-up is een kopie van
   * persoonsgegevens; de gebruiker moet ze één voor één kunnen opruimen zodra ze ze bewaard heeft
   * of niet meer nodig heeft, zonder ook het lopende plan te wissen (ADR-0001, ADR-0007).
   * Een back-up die al weg is (bv. door een ander tabblad), is geen fout.
   */
  deleteBackup(id: number): Promise<void>
  /**
   * Vervangt de tekst van álle documenten en álle back-ups, plus meta, in één transactie (#12,
   * versleuteling.md §3.5: alles opnieuw versleutelen). Waarom "alle" en zo streng: na deze stap
   * mag er geen enkel record met de oude tekst (bv. onversleuteld) overblijven. Daarom een
   * ConflictError, en verandert er niets, als:
   * - een document een andere etag heeft, of er een document bij kwam of verdween;
   * - een back-up verdween of er een bij kwam (een verwijderde back-up nooit terugzetten);
   * - `metaAbsent` of `metaEquals` niet klopt (zoals bij AtomicExtra).
   * De etag van een document blijft gelijk: de inhoud verandert niet, alleen de vorm. Zo krijgt
   * een tabblad dat dit document open heeft geen onnodig conflict.
   */
  replaceTexts(input: ReplaceTextsInput): Promise<void>
  /** Wist documenten, back-ups en meta. */
  clear(): Promise<void>
  /** Sluit de verbinding (nodig vóór een database verwijderd kan worden). */
  close(): void
}

export interface ReplaceTextsInput {
  docs: { id: string; etag: string; text: string }[]
  backups: { id: number; text: string }[]
  meta?: Record<string, unknown>
  metaAbsent?: AtomicExtra['metaAbsent']
  metaEquals?: AtomicExtra['metaEquals']
}

export interface AtomicExtra {
  meta?: Record<string, unknown>
  /**
   * Documenten die in dezelfde transactie verdwijnen, met de etag die de app het laatst zag.
   * Waarom met etag: een ander tabblad kan dat document intussen bewaard hebben; dan is
   * verwijderen gegevensverlies en faalt alles met een ConflictError. Een document dat al weg
   * is, is ook een ConflictError: dan heeft iemand anders (een ander tabblad) de opslag
   * gewijzigd, en het beeld van de oproeper is verouderd.
   */
  remove?: { id: string; etag: string }[]
  /**
   * ConflictError (en niets gebeurt) als één van deze meta-sleutels nu een andere waarde heeft.
   * `undefined` betekent: de sleutel moet afwezig zijn. Alleen primitieve waarden (`===`).
   * Waarom: de app verzet `current` naar een ander document alleen als `current` nog wijst naar
   * wat zij het laatst zag. Anders zet een tweede tabblad stil zijn plan als `current` en blijft
   * het plan van het eerste als onbereikbaar wees-record achter (zelfde idee als `ifMatch`).
   */
  metaEquals?: Record<string, string | number | boolean | undefined>
  /**
   * ConflictError (en niets gebeurt) als één van deze meta-sleutels al gezet is. Zo kan een
   * eenmalige stap (de migratie uit localStorage) niet twee keer gebeuren, ook niet als twee
   * tabbladen tegelijk starten.
   */
  metaAbsent?: string[]
  /** Ruwe teksten die als back-up bewaard worden, met een foutcode als reden. */
  backups?: { text: string; reason: string }[]
}
