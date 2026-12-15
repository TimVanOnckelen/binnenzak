/*
 * Connector in het geheugen: niets blijft bewaard na het sluiten van het tabblad.
 *
 * Waarvoor: de tests van de app, en later de gedeelde modus (#13, ADR-0007/B-01), waar op een
 * gedeeld toestel niets in IndexedDB mag blijven staan. Dezelfde etag-semantiek als IndexedDB,
 * zodat de app in beide gevallen dezelfde code volgt.
 */
import { ConflictError, NotFoundError } from './errors'
import { MAX_BACKUPS } from './types'
import type { AtomicExtra, BackupRecord, Capabilities, DocumentRef, LocalStore, OpenResult, SaveOptions } from './types'

interface StoredDoc {
  id: string
  name: string
  text: string
  etag: string
  updatedAt: string
}

/** De gegevens zelf, apart zodat twee instanties (twee "tabbladen") ze in een test kunnen delen. */
export interface MemoryData {
  documents: Map<string, StoredDoc>
  backups: BackupRecord[]
  meta: Map<string, unknown>
}

const CAPABILITIES: Capabilities = { list: true, delete: true, conflictDetection: true, overwrite: true }

export function createMemoryConnector(opts: { data?: MemoryData } = {}): LocalStore {
  const data: MemoryData = opts.data ?? { documents: new Map(), backups: [], meta: new Map() }
  let nextBackup = data.backups.reduce((n, b) => Math.max(n, b.id), 0) + 1

  const toRef = (d: StoredDoc): DocumentRef => ({ connector: 'memory', id: d.id, name: d.name, etag: d.etag, updatedAt: d.updatedAt })

  /** Controleert ifMatch en geeft het nieuwe record terug, zonder iets te wijzigen. */
  function prepare(text: string, opts: SaveOptions): StoredDoc {
    const id = opts.ref?.id ?? opts.id ?? crypto.randomUUID()
    const existing = data.documents.get(id)
    if (opts.ifMatch === undefined) {
      if (existing) throw new ConflictError()
    } else if (!existing || existing.etag !== opts.ifMatch) {
      throw new ConflictError()
    }
    return {
      id,
      name: opts.name ?? opts.ref?.name ?? existing?.name ?? '',
      text,
      etag: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
    }
  }

  const trimListeners = new Set<(dropped: number) => void>()

  function checkRemove(extra: AtomicExtra, keepId?: string) {
    for (const k of extra.metaAbsent ?? []) if (data.meta.has(k)) throw new ConflictError()
    for (const [k, v] of Object.entries(extra.metaEquals ?? {})) if (data.meta.get(k) !== v) throw new ConflictError()
    for (const r of extra.remove ?? []) {
      const d = data.documents.get(r.id)
      if (r.id !== keepId && d?.etag !== r.etag) throw new ConflictError()
    }
  }

  /** B-32: hoogstens MAX_BACKUPS; de oudste (laagste id) valt weg. */
  function trimBackups() {
    data.backups.sort((a, b) => a.id - b.id)
    if (data.backups.length <= MAX_BACKUPS) return
    const dropped = data.backups.splice(0, data.backups.length - MAX_BACKUPS).length
    for (const l of [...trimListeners]) {
      try {
        l(dropped)
      } catch {
        // Een luisteraar mag de opslag nooit breken.
      }
    }
  }

  function applyExtra(extra: AtomicExtra, keepId?: string) {
    for (const r of extra.remove ?? []) if (r.id !== keepId) data.documents.delete(r.id)
    for (const b of extra.backups ?? []) data.backups.push({ id: nextBackup++, text: b.text, reason: b.reason, at: new Date().toISOString() })
    trimBackups()
    setMetaSync(extra.meta ?? {})
  }

  function setMetaSync(entries: Record<string, unknown>) {
    for (const [k, v] of Object.entries(entries)) {
      if (v === undefined) data.meta.delete(k)
      else data.meta.set(k, structuredClone(v))
    }
  }

  const connector: LocalStore = {
    id: 'memory',
    capabilities: () => ({ ...CAPABILITIES }),

    async list() {
      return [...data.documents.values()].map(toRef)
    },

    async open(ref?: DocumentRef): Promise<OpenResult> {
      const d = ref && data.documents.get(ref.id)
      if (!d) throw new NotFoundError()
      return { ref: toRef(d), text: d.text }
    },

    async save(text, opts = {}) {
      const d = prepare(text, opts)
      data.documents.set(d.id, d)
      return toRef(d)
    },

    async delete(ref) {
      if (!data.documents.delete(ref.id)) throw new NotFoundError()
    },

    async getMeta(key) {
      return structuredClone(data.meta.get(key))
    },

    async setMeta(entries) {
      setMetaSync(entries)
    },

    async saveAtomic(text, opts, extra: AtomicExtra) {
      // Alles eerst voorbereiden; pas daarna wijzigen. Zo is een fout altijd "niets gebeurd".
      const d = prepare(text, opts)
      checkRemove(extra, d.id)
      data.documents.set(d.id, d)
      applyExtra(extra, d.id)
      return toRef(d)
    },

    async commit(extra) {
      checkRemove(extra)
      applyExtra(extra)
    },

    async moveToBackup(ref, reason, clearMeta = []) {
      const d = data.documents.get(ref.id)
      if (!d) throw new NotFoundError()
      const id = nextBackup++
      data.backups.push({ id, text: d.text, reason, at: new Date().toISOString() })
      trimBackups()
      data.documents.delete(ref.id)
      for (const k of clearMeta) data.meta.delete(k)
      return id
    },

    onBackupsTrimmed(listener) {
      trimListeners.add(listener)
      return () => {
        trimListeners.delete(listener)
      }
    },

    async listBackups() {
      return data.backups.map((b) => ({ ...b }))
    },

    async deleteBackup(id) {
      const i = data.backups.findIndex((b) => b.id === id)
      if (i >= 0) data.backups.splice(i, 1)
    },

    async replaceTexts(input) {
      // Eerst alles controleren, dan pas wijzigen: een fout is altijd "niets gebeurd".
      checkRemove({ metaAbsent: input.metaAbsent, metaEquals: input.metaEquals })
      const docs = new Map(input.docs.map((d) => [d.id, d]))
      if (docs.size !== data.documents.size) throw new ConflictError()
      for (const d of data.documents.values()) if (docs.get(d.id)?.etag !== d.etag) throw new ConflictError()
      const backups = new Map(input.backups.map((b) => [b.id, b]))
      if (backups.size !== data.backups.length || data.backups.some((b) => !backups.has(b.id))) throw new ConflictError()
      for (const d of data.documents.values()) d.text = docs.get(d.id)!.text
      for (const b of data.backups) b.text = backups.get(b.id)!.text
      setMetaSync(input.meta ?? {})
    },

    async clear() {
      data.documents.clear()
      data.backups.length = 0
      data.meta.clear()
    },

    close() {},
  }
  return connector
}
