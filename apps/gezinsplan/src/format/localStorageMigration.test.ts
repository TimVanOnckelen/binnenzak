import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixture } from '../../../../packages/core/src/testkit'
import { serializePlan, type OpenedPlan } from './gezinsplan'
import { DOCUMENT_KEY, LEGACY_KEY, persistDocument, startFromStorage, type StorageLike } from './localStorageMigration'

// Spec docs/specs/bestandsformaat.md §5.1 en §11.11.

const serialize = (o: OpenedPlan) => serializePlan(o.plan, o.meta, { sanitize: false })
const LEGACY = fixture('import/autosave.json').text
const SECRET = 'Geheime voornaam'

/** Een Storage in het geheugen met een quota in tekens, zoals de browser (±5 miljoen). */
class QuotaStorage implements StorageLike {
  data = new Map<string, string>()
  writes: string[] = []
  quota: number
  constructor(quota = Number.POSITIVE_INFINITY) {
    this.quota = quota
  }
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null
  }
  removeItem(k: string) {
    this.data.delete(k)
  }
  setItem(k: string, v: string) {
    const used = [...this.data].reduce((n, [key, val]) => (key === k ? n : n + key.length + val.length), 0)
    if (used + k.length + v.length > this.quota) throw new DOMException(`vol: ${SECRET}`, 'QuotaExceededError')
    this.writes.push(k)
    this.data.set(k, v)
  }
}

let log: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  log = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('§11.11 eenmalige migratie van localStorage', () => {
  it('(a) alleen de oude sleutel: nieuwe sleutel geschreven, oude weg', () => {
    const storage = new QuotaStorage()
    storage.setItem(LEGACY_KEY, LEGACY)
    const state = startFromStorage(storage, { serialize })
    expect(state).toMatchObject({ kind: 'loaded', source: 'legacy', persisted: true })
    expect(storage.getItem(LEGACY_KEY)).toBeNull()
    const doc = JSON.parse(storage.getItem(DOCUMENT_KEY)!)
    expect(doc).toMatchObject({ formatVersion: 1, app: 'gezinsplan', schemaVersion: 2 })
    expect(doc.payload.familyMember.name).toBe('Sam')
  })

  it('(b) beide sleutels: de nieuwe wordt gebruikt en er verandert niets', () => {
    const storage = new QuotaStorage()
    const doc = fixture('geldig/plan-v2.binnenzak').text
    storage.setItem(DOCUMENT_KEY, doc)
    storage.setItem(LEGACY_KEY, LEGACY)
    storage.writes = []
    const state = startFromStorage(storage, { serialize })
    expect(state).toMatchObject({ kind: 'loaded', source: 'document' })
    expect(storage.writes).toEqual([])
    expect(storage.getItem(DOCUMENT_KEY)).toBe(doc)
    expect(storage.getItem(LEGACY_KEY)).toBe(LEGACY)
  })

  it('(c) schrijven faalt (QuotaExceededError): oude sleutel terug, plan in het geheugen', () => {
    // Quota net groot genoeg voor het oude plan, niet voor de envelop.
    const storage = new QuotaStorage(LEGACY_KEY.length + LEGACY.length + 10)
    storage.setItem(LEGACY_KEY, LEGACY)
    const state = startFromStorage(storage, { serialize })
    expect(state).toMatchObject({ kind: 'loaded', source: 'legacy', persisted: false })
    expect(state.kind === 'loaded' && state.opened.plan.familyMember.name).toBe('Sam')
    expect(storage.getItem(LEGACY_KEY)).toBe(LEGACY)
    expect(storage.getItem(DOCUMENT_KEY)).toBeNull()
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    expect(JSON.stringify(log.mock.calls)).toContain('QuotaExceededError')
  })

  it('(c) eerst wissen, dan schrijven: samen passen ze niet, na elkaar wel', () => {
    const probe = withLegacy()
    startFromStorage(probe, { serialize })
    const doc = probe.getItem(DOCUMENT_KEY)!
    // Ruimte voor één van de twee, niet voor beide.
    const storage = new QuotaStorage(Math.max(LEGACY.length, doc.length) + 40)
    storage.setItem(LEGACY_KEY, LEGACY)
    const state = startFromStorage(storage, { serialize })
    expect(state).toMatchObject({ kind: 'loaded', persisted: true })
    expect(storage.getItem(LEGACY_KEY)).toBeNull()
    expect(storage.getItem(DOCUMENT_KEY)).not.toBeNull()
  })

  it('(d) onleesbare oude inhoud: blijft staan, leeg plan, alleen het fouttype in de log', () => {
    const storage = new QuotaStorage()
    const broken = `{"naam": "${SECRET}"`
    storage.setItem(LEGACY_KEY, broken)
    expect(startFromStorage(storage, { serialize })).toEqual({ kind: 'empty' })
    expect(storage.getItem(LEGACY_KEY)).toBe(broken)
    expect(storage.getItem(DOCUMENT_KEY)).toBeNull()
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
    // Ook JSON die geen plan is, blijft staan.
    storage.setItem(LEGACY_KEY, '[1,2]')
    expect(startFromStorage(storage, { serialize })).toEqual({ kind: 'empty' })
    expect(storage.getItem(LEGACY_KEY)).toBe('[1,2]')
  })

  it('(e) een tweede start doet niets meer', () => {
    const storage = new QuotaStorage()
    storage.setItem(LEGACY_KEY, LEGACY)
    const first = startFromStorage(storage, { serialize })
    const stored = storage.getItem(DOCUMENT_KEY)
    storage.writes = []
    const second = startFromStorage(storage, { serialize })
    expect(storage.writes).toEqual([])
    expect(storage.getItem(DOCUMENT_KEY)).toBe(stored)
    expect(second.kind === 'loaded' && second.opened.plan).toEqual(first.kind === 'loaded' && first.opened.plan)
  })

  it('niets bewaard: leeg', () => {
    expect(startFromStorage(new QuotaStorage(), { serialize })).toEqual({ kind: 'empty' })
  })

  it('een document van een nieuwere versie wordt getoond maar geblokkeerd voor overschrijven', () => {
    const storage = new QuotaStorage()
    storage.setItem(DOCUMENT_KEY, fixture('toekomst/schema-99.binnenzak').text)
    const state = startFromStorage(storage, { serialize })
    expect(state).toMatchObject({ kind: 'blocked', code: 'nieuwere-payload' })
    expect(state.kind === 'blocked' && state.opened?.readOnly).toBe(true)
    storage.setItem(DOCUMENT_KEY, fixture('toekomst/format-2.binnenzak').text)
    expect(startFromStorage(storage, { serialize })).toEqual({ kind: 'blocked', code: 'nieuwere-envelop' })
  })

  it('een kapot document valt terug op de oude sleutel', () => {
    const storage = new QuotaStorage()
    storage.setItem(DOCUMENT_KEY, `{"kapot": "${SECRET}"`)
    storage.setItem(LEGACY_KEY, LEGACY)
    expect(startFromStorage(storage, { serialize })).toMatchObject({ kind: 'loaded', source: 'legacy', persisted: true })
    expect(storage.getItem(LEGACY_KEY)).toBeNull()
    expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET)
  })
})

describe('persistDocument', () => {
  it('zonder oude sleutel: gewoon schrijven', () => {
    const storage = new QuotaStorage()
    persistDocument(storage, '{}')
    expect(storage.getItem(DOCUMENT_KEY)).toBe('{}')
  })
  it('met oude sleutel: die verdwijnt na een geslaagde write', () => {
    const storage = withLegacy()
    persistDocument(storage, '{}')
    expect(storage.getItem(LEGACY_KEY)).toBeNull()
  })
  it('met oude sleutel en een mislukte write: oude terug en de fout gaat door', () => {
    const storage = new QuotaStorage(LEGACY_KEY.length + LEGACY.length + 5)
    storage.setItem(LEGACY_KEY, LEGACY)
    expect(() => persistDocument(storage, 'x'.repeat(LEGACY.length * 2))).toThrow(/vol/)
    expect(storage.getItem(LEGACY_KEY)).toBe(LEGACY)
  })
})

function withLegacy() {
  const storage = new QuotaStorage()
  storage.setItem(LEGACY_KEY, LEGACY)
  return storage
}
