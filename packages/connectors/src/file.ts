/*
 * Bestandsconnector (ADR-0002 punt 4): een `.binnenzak`-bestand op de schijf van de gebruiker.
 *
 * Twee paden, gekozen per sessie op basis van feature-detectie en nooit op de user-agent (die
 * liegt, en een nieuwe Safari met de API moet die meteen krijgen):
 *
 * - Native (Chrome, Edge): File System Access API. De gebruiker kiest een bestand; daarna kan de
 *   app naar hetzelfde bestand terugschrijven, met `ifMatch` tegen een wijziging van elders.
 * - Terugval (Safari, iOS, Firefox): <input type=file> om te openen en <a download> om te
 *   bewaren. Elke save is een nieuwe download: er wordt nooit iets overschreven, dus er is ook
 *   geen conflict mogelijk en `ifMatch` wordt genegeerd.
 *
 * Privacy (ADR-0001): alles blijft lokaal; geen netwerk. Een FileSystemFileHandle blijft alleen
 * in het geheugen van dit tabblad (een Map), nooit in IndexedDB: "recente bestanden" valt buiten
 * #11. Fouten dragen nooit de bestandsnaam of inhoud.
 */
import { FILE_EXTENSION, FormatError, MIME_TYPE, READ_MAX_BYTES, decodeFileBytes } from '@binnenzak/core'
import { AbortError, ConflictError, NotFoundError, NotSupportedError, PermissionError, toConnectorError } from './errors'
import type { FsaFileHandle, FsaFileType, FsaOpenOptions, FsaSaveOptions } from './fsa'
import type { Capabilities, DocumentRef, OpenResult, SaveOptions, StorageConnector } from './types'

/** Wat de connector van het venster gebruikt. Injecteerbaar voor tests. */
export interface FileWindow {
  showOpenFilePicker?: (o: FsaOpenOptions) => Promise<FsaFileHandle[]>
  showSaveFilePicker?: (o: FsaSaveOptions) => Promise<FsaFileHandle>
  document: Pick<Document, 'createElement'>
  URL: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>
  setTimeout: (fn: () => void, ms?: number) => unknown
}

export interface FileConnectorOptions {
  window?: FileWindow
  /**
   * Extra bestandstypes die geopend mogen worden (bv. `.gpl` in Gezinsplan). Bewaren gebeurt
   * altijd als `.binnenzak` (ADR-0003).
   */
  extraOpenTypes?: Record<string, string[]>
}

/**
 * Hoe lang een Blob-URL na de klik op <a download> blijft bestaan. Meteen vrijgeven werkt in
 * Chrome, maar kan op iOS de download breken (niet geverifieerd); een seconde is ruim en kost
 * niets: de Blob staat toch al in het geheugen.
 */
export const REVOKE_DELAY_MS = 1000

const BINNENZAK_TYPE: FsaFileType = { description: 'binnenzak-bestand', accept: { [MIME_TYPE]: [FILE_EXTENSION] } }

const etagOf = (f: File): string => `${f.lastModified}:${f.size}`

/** Grootte vóór het inlezen: een bestand van honderden MB zou het tabblad laten vastlopen (spec §6). */
async function readFile(file: File): Promise<string> {
  if (file.size > READ_MAX_BYTES) throw new FormatError('te-groot')
  return decodeFileBytes(new Uint8Array(await file.arrayBuffer()))
}

/** Een fout van de browser-API naar een fout van de connector, zonder boodschap. */
function mapError(e: unknown): Error {
  if (e instanceof FormatError) return e
  const name = (e as { name?: unknown } | null)?.name
  if (name === 'AbortError') return new AbortError()
  // Geen gebruikersgebaar meer, of de gebruiker/het beleid weigert de toegang.
  if (name === 'NotAllowedError' || name === 'SecurityError') return new PermissionError()
  if (name === 'NotFoundError') return new NotFoundError()
  return toConnectorError(e)
}

export interface FileConnector extends StorageConnector {
  /** true als dit document via de File System Access API naar zijn bestand kan terugschrijven. */
  hasHandle(ref: DocumentRef): boolean
}

export function createFileConnector(opts: FileConnectorOptions = {}): FileConnector {
  const w: FileWindow = opts.window ?? (globalThis as unknown as FileWindow)
  const native = typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function'
  const handles = new Map<string, FsaFileHandle>()
  const openTypes: FsaFileType = {
    description: BINNENZAK_TYPE.description,
    accept: { ...BINNENZAK_TYPE.accept, ...(opts.extraOpenTypes ?? {}) },
  }

  const capabilities: Capabilities = native
    ? { list: false, delete: false, conflictDetection: true, overwrite: true, native: true }
    : { list: false, delete: false, conflictDetection: false, overwrite: false, native: false }

  const refFor = (handle: FsaFileHandle, file: File, id: string = crypto.randomUUID()): DocumentRef => {
    handles.set(id, handle)
    return { connector: 'file', id, name: handle.name, etag: etagOf(file), updatedAt: new Date(file.lastModified).toISOString() }
  }

  async function write(handle: FsaFileHandle, text: string) {
    if (!handle.createWritable) throw new NotSupportedError()
    const writable = await handle.createWritable()
    // Een Blob van een string is UTF-8 zonder BOM (spec bestandsformaat §1).
    await writable.write(new Blob([text], { type: MIME_TYPE }))
    await writable.close()
  }

  /**
   * Schrijftoegang. Moet starten binnen het gebruikersgebaar (de klik op "Bewaren"): de
   * oproeper mag vóór `save` dus niets awaiten. Eerst vragen of we ze al hebben, zodat er geen
   * onnodige prompt verschijnt.
   */
  async function ensureWritePermission(handle: FsaFileHandle) {
    const mode = { mode: 'readwrite' } as const
    if ((await handle.queryPermission?.(mode)) === 'granted') return
    if (!handle.requestPermission) return // Geen permissiemodel: de browser beslist bij het schrijven.
    if ((await handle.requestPermission(mode)) !== 'granted') throw new PermissionError()
  }

  async function nativeOpen(ref?: DocumentRef): Promise<OpenResult> {
    let handle: FsaFileHandle | undefined
    if (ref) {
      handle = handles.get(ref.id)
      if (!handle) throw new NotFoundError()
    } else {
      ;[handle] = await w.showOpenFilePicker!({ types: [openTypes], multiple: false })
      if (!handle) throw new AbortError()
    }
    const file = await handle.getFile()
    const text = await readFile(file)
    return { ref: refFor(handle, file, ref?.id), text }
  }

  async function nativeSave(text: string, o: SaveOptions): Promise<DocumentRef> {
    if (!o.ref) {
      const handle = await w.showSaveFilePicker!({
        suggestedName: o.name ?? `document${FILE_EXTENSION}`,
        types: [BINNENZAK_TYPE],
      })
      await write(handle, text)
      return refFor(handle, await handle.getFile())
    }
    const handle = handles.get(o.ref.id)
    if (!handle) throw new NotFoundError()
    // Zonder ifMatch alleen aanmaken (types.ts): een bestaand bestand blind overschrijven niet.
    if (o.ifMatch === undefined) throw new ConflictError()
    await ensureWritePermission(handle)
    // Restrisico: tussen deze controle en het schrijven zit een klein venster waarin een ander
    // programma het bestand kan wijzigen. De API kent geen atomische compare-and-swap.
    if (etagOf(await handle.getFile()) !== o.ifMatch) throw new ConflictError()
    await write(handle, text)
    return refFor(handle, await handle.getFile(), o.ref.id)
  }

  function fallbackOpen(ref?: DocumentRef): Promise<OpenResult> {
    // Een download heeft geen handle: wat ooit bewaard werd, kan alleen via de kiezer terug.
    if (ref) return Promise.reject(new NotFoundError())
    return new Promise<OpenResult>((resolve, reject) => {
      const input = w.document.createElement('input')
      input.type = 'file'
      input.accept = Object.values(openTypes.accept).flat().join(',')
      input.addEventListener('change', () => {
        const file = input.files?.[0]
        if (!file) return reject(new AbortError())
        readFile(file).then(
          (text) => resolve({ ref: { connector: 'file', id: crypto.randomUUID(), name: file.name, etag: etagOf(file) }, text }),
          (e: unknown) => reject(mapError(e)),
        )
      })
      // Oudere browsers sturen geen `cancel`: dan blijft deze belofte hangen, zonder gevolgen.
      input.addEventListener('cancel', () => reject(new AbortError()))
      input.click()
    })
  }

  function fallbackSave(text: string, o: SaveOptions): DocumentRef {
    const name = o.name ?? o.ref?.name ?? `document${FILE_EXTENSION}`
    const url = w.URL.createObjectURL(new Blob([text], { type: MIME_TYPE }))
    const a = w.document.createElement('a')
    a.href = url
    a.download = name
    a.rel = 'noopener'
    a.click()
    w.setTimeout(() => w.URL.revokeObjectURL(url), REVOKE_DELAY_MS)
    // Een nieuw document per download; de etag is willekeurig, want er valt niets te vergelijken.
    return { connector: 'file', id: crypto.randomUUID(), name, etag: crypto.randomUUID(), updatedAt: new Date().toISOString() }
  }

  return {
    id: 'file',
    capabilities: () => ({ ...capabilities }),
    hasHandle: (ref) => native && ref.connector === 'file' && handles.has(ref.id),
    list: () => Promise.reject(new NotSupportedError()),
    delete: () => Promise.reject(new NotSupportedError()),

    async open(ref) {
      try {
        return native ? await nativeOpen(ref) : await fallbackOpen(ref)
      } catch (e) {
        throw mapError(e)
      }
    },

    async save(text, o = {}) {
      try {
        return native ? await nativeSave(text, o) : fallbackSave(text, o)
      } catch (e) {
        throw mapError(e)
      }
    },
  }
}
