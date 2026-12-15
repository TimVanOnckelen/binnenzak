import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeviceMode } from './devicePolicy'
import { SETTING_KEYS, createSettingsStore } from './settings'

// #106, shell.md §2.2 en §6: gedeelde instellingen zonder inhoud. Allowlist per sleutel; in
// `shared` wordt nooit geschreven; een geblokkeerde localStorage valt terug op het geheugen.

/** Een Storage in het geheugen met spionnen, zodat we zien wat er gelezen en geschreven wordt. */
function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: vi.fn((k: string) => (data.has(k) ? data.get(k)! : null)),
    setItem: vi.fn((k: string, v: string) => void data.set(k, String(v))),
    removeItem: vi.fn((k: string) => void data.delete(k)),
  }
}

const personal = () => 'personal' as DeviceMode
const shared = () => 'shared' as DeviceMode

afterEach(() => vi.restoreAllMocks())

describe('createSettingsStore', () => {
  it('gebruikt de vaste sleutelnamen uit shell.md §2.2', () => {
    expect(SETTING_KEYS).toEqual({ thema: 'binnenzak_thema', opslag: 'binnenzak_opslag', gebruik: 'binnenzak_gebruik' })
  })

  it('bewaart en leest een geldige waarde in personal', () => {
    const storage = memoryStorage()
    const a = createSettingsStore({ mode: personal, storage: () => storage })
    a.set('thema', 'donker')
    a.set('opslag', 'toestel')
    expect(storage.data.get('binnenzak_thema')).toBe('donker')
    // Een nieuwe store (herladen) leest dezelfde waarde terug.
    const b = createSettingsStore({ mode: personal, storage: () => storage })
    expect(b.get('thema')).toBe('donker')
    expect(b.get('opslag')).toBe('toestel')
  })

  it('niet gezet: null', () => {
    const s = createSettingsStore({ mode: personal, storage: () => memoryStorage() })
    expect(s.get('thema')).toBeNull()
    expect(s.get('gebruik')).toBeNull()
  })

  it.each([
    ['thema', 'roze'],
    ['thema', 'Sam Peeters'],
    ['thema', '"donker"'],
    ['opslag', 'https://evil.example/x'],
    ['opslag', 'dropbox'],
    ['gebruik', 'betalend'],
    ['thema', 'x'.repeat(10_000)],
  ] as const)('een ongeldige waarde (%s = %s) telt als niet gezet en wordt niet gelogd', (key, value) => {
    const warn = vi.spyOn(console, 'warn')
    const error = vi.spyOn(console, 'error')
    const log = vi.spyOn(console, 'log')
    const storage = memoryStorage({ [SETTING_KEYS[key]]: value })
    const s = createSettingsStore({ mode: personal, storage: () => storage })
    expect(s.get(key)).toBeNull()
    for (const spy of [warn, error, log]) expect(spy).not.toHaveBeenCalled()
  })

  it('weigert een ongeldige waarde bij set, zonder iets te schrijven', () => {
    const storage = memoryStorage()
    const s = createSettingsStore({ mode: personal, storage: () => storage })
    expect(() => s.set('thema', 'roze' as never)).toThrow()
    expect(() => s.set('onbekend' as never, 'licht' as never)).toThrow()
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('schrijft in shared nooit naar de opslag en leest er ook niet uit', () => {
    const storage = memoryStorage({ binnenzak_thema: 'donker' })
    const s = createSettingsStore({ mode: shared, storage: () => storage })
    // Een restant van een vorige sessie telt niet: in shared bestaat er geen lokale keuze.
    expect(s.get('thema')).toBeNull()
    s.set('thema', 'licht')
    s.set('opslag', 'toestel')
    expect(s.get('thema')).toBe('licht')
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.getItem).not.toHaveBeenCalled()
  })

  it('leest de modus bij elke oproep: wordt het shared, dan stopt het schrijven meteen', () => {
    let mode: DeviceMode = 'personal'
    const storage = memoryStorage()
    const s = createSettingsStore({ mode: () => mode, storage: () => storage })
    s.set('thema', 'licht')
    mode = 'shared'
    s.set('thema', 'donker')
    expect(storage.data.get('binnenzak_thema')).toBe('licht')
    expect(s.get('thema')).toBe('donker')
  })

  it('een modusfunctie die gooit of iets onverwachts geeft, telt als shared (fail-closed)', () => {
    const storage = memoryStorage()
    const a = createSettingsStore({ mode: () => { throw new Error('kapot') }, storage: () => storage })
    a.set('thema', 'licht')
    const b = createSettingsStore({ mode: () => 'gedeeld' as DeviceMode, storage: () => storage })
    b.set('thema', 'licht')
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('een geblokkeerde localStorage die gooit: alleen in het geheugen, zonder fout', () => {
    const throwing = {
      getItem: vi.fn(() => { throw new DOMException('Sam Peeters', 'SecurityError') }),
      setItem: vi.fn(() => { throw new DOMException('Sam Peeters', 'QuotaExceededError') }),
      removeItem: vi.fn(() => { throw new DOMException('', 'SecurityError') }),
    }
    const s = createSettingsStore({ mode: personal, storage: () => throwing })
    expect(() => s.set('thema', 'donker')).not.toThrow()
    expect(s.get('thema')).toBe('donker')
    // Ook als de getter zelf gooit (window.localStorage met cookies uit).
    const t = createSettingsStore({ mode: personal, storage: () => { throw new DOMException('', 'SecurityError') } })
    t.set('opslag', 'toestel')
    expect(t.get('opslag')).toBe('toestel')
  })

  it('reset wist alleen het geheugen, niet de opslag', () => {
    const storage = memoryStorage()
    const s = createSettingsStore({ mode: shared, storage: () => storage })
    s.set('thema', 'donker')
    s.reset()
    expect(s.get('thema')).toBeNull()
  })
})
