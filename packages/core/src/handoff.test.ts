import { describe, expect, it, vi } from 'vitest'
import { HANDOFF_KEY, takeHandoff, writeHandoff } from './handoff'

// #106, shell.md §2.3: de shell geeft via sessionStorage door welk document een app moet openen.
// Eén keer lezen, meteen weg, en alles wat niet exact klopt, wordt genegeerd.

const KEY = '3f2c9a1e-7b4d-4c8e-9f10-2a6b5c4d3e21'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: vi.fn((k: string) => (data.has(k) ? data.get(k)! : null)),
    setItem: vi.fn((k: string, v: string) => void data.set(k, String(v))),
    removeItem: vi.fn((k: string) => void data.delete(k)),
  }
}

describe('writeHandoff', () => {
  it('schrijft exact {app, key} in personal', () => {
    const s = memoryStorage()
    expect(writeHandoff(s, { app: 'gezinsplan', key: KEY }, 'personal')).toBe(true)
    expect(JSON.parse(s.data.get(HANDOFF_KEY)!)).toEqual({ app: 'gezinsplan', key: KEY })
  })

  it('schrijft niets in shared', () => {
    const s = memoryStorage()
    expect(writeHandoff(s, { app: 'gezinsplan', key: KEY }, 'shared')).toBe(false)
    expect(s.setItem).not.toHaveBeenCalled()
  })

  it('weigert een ongeldige app of key, en neemt geen extra velden mee', () => {
    const s = memoryStorage()
    expect(writeHandoff(s, { app: 'Gezinsplan', key: KEY }, 'personal')).toBe(false)
    expect(writeHandoff(s, { app: 'gezinsplan', key: 'Sam Peeters' }, 'personal')).toBe(false)
    expect(s.setItem).not.toHaveBeenCalled()
    writeHandoff(s, { app: 'gezinsplan', key: KEY, titel: 'Sam Peeters' } as never, 'personal')
    expect(s.data.get(HANDOFF_KEY)).not.toContain('Sam')
  })

  it('een sessionStorage die gooit: false, geen fout', () => {
    const s = { setItem: () => { throw new DOMException('', 'QuotaExceededError') } }
    expect(writeHandoff(s, { app: 'gezinsplan', key: KEY }, 'personal')).toBe(false)
    expect(writeHandoff(undefined, { app: 'gezinsplan', key: KEY }, 'personal')).toBe(false)
  })
})

describe('takeHandoff', () => {
  it('leest één keer en verwijdert de sleutel meteen', () => {
    const s = memoryStorage({ [HANDOFF_KEY]: JSON.stringify({ app: 'gezinsplan', key: KEY }) })
    expect(takeHandoff(s, 'gezinsplan', 'personal')).toBe(KEY)
    expect(s.data.has(HANDOFF_KEY)).toBe(false)
    expect(takeHandoff(s, 'gezinsplan', 'personal')).toBeNull()
  })

  it.each([
    ['een andere app', JSON.stringify({ app: 'netwerkkaart', key: KEY })],
    ['geen UUID', JSON.stringify({ app: 'gezinsplan', key: 'Sam Peeters' })],
    ['een UUID in hoofdletters', JSON.stringify({ app: 'gezinsplan', key: KEY.toUpperCase() })],
    ['ongeldige JSON', '{app:gezinsplan'],
    ['extra velden', JSON.stringify({ app: 'gezinsplan', key: KEY, titel: 'Sam Peeters' })],
    ['een array', JSON.stringify(['gezinsplan', KEY])],
    ['null', 'null'],
    ['een string', JSON.stringify(KEY)],
    ['te lang', JSON.stringify({ app: 'gezinsplan', key: KEY }) + ' '.repeat(1000)],
    ['__proto__', `{"__proto__":{"app":"gezinsplan"},"app":"gezinsplan","key":"${KEY}"}`],
  ])('negeert %s, en verwijdert de sleutel toch', (_naam, raw) => {
    const warn = vi.spyOn(console, 'warn')
    const s = memoryStorage({ [HANDOFF_KEY]: raw })
    expect(takeHandoff(s, 'gezinsplan', 'personal')).toBeNull()
    expect(s.data.has(HANDOFF_KEY)).toBe(false)
    expect(warn).not.toHaveBeenCalled()
  })

  it('in shared: altijd null, en de sleutel is weg', () => {
    const s = memoryStorage({ [HANDOFF_KEY]: JSON.stringify({ app: 'gezinsplan', key: KEY }) })
    expect(takeHandoff(s, 'gezinsplan', 'shared')).toBeNull()
    expect(s.data.has(HANDOFF_KEY)).toBe(false)
  })

  it('een sessionStorage die gooit: null, geen fout', () => {
    const s = { getItem: () => { throw new DOMException('', 'SecurityError') }, removeItem: () => { throw new DOMException('', 'SecurityError') } }
    expect(takeHandoff(s, 'gezinsplan', 'personal')).toBeNull()
    expect(takeHandoff(undefined, 'gezinsplan', 'personal')).toBeNull()
  })
})
