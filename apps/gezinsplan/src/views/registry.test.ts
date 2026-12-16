import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEW, VIEWS, VIEW_KEYS, isViewKey, resolveView, type ViewDefinition } from './registry'

// Spec docs/specs/weergaven.md §7 en §10 (B-56), bouwplan #158 T6.

afterEach(() => vi.restoreAllMocks())

const Test = () => null
const withBoom: ViewDefinition[] = [VIEWS[0], { key: 'boom', labelKey: 'weergaven.boom', Component: Test }]

describe('allowlist van weergaven', () => {
  it('bevat precies de vijf weergaven uit de spec, met mindmap als standaard', () => {
    expect(VIEW_KEYS).toEqual(['mindmap', 'boom', 'tabel', 'kaarten', 'levenswiel'])
    expect(DEFAULT_VIEW).toBe('mindmap')
  })

  it('isViewKey aanvaardt alleen een exacte sleutel uit de lijst', () => {
    for (const k of VIEW_KEYS) expect(isViewKey(k)).toBe(true)
    for (const v of [undefined, null, '', 'tijdlijn', 42, '__proto__', 'constructor', 'toString', 'MINDMAP', ' mindmap', 'mindmap ', {}, ['mindmap'], 'x'.repeat(10_000)]) {
      expect(isViewKey(v), String(v).slice(0, 20)).toBe(false)
    }
  })

  it('het register bevat sinds #159 de mindmap, de boom en de tabel, en elke sleutel staat in de allowlist', () => {
    expect(VIEWS.map((v) => v.key)).toEqual(['mindmap', 'boom', 'tabel', 'kaarten', 'levenswiel'])
    expect(VIEWS.filter((v) => v.key !== 'mindmap').every((v) => v.Component !== undefined)).toBe(true)
    for (const v of VIEWS) expect(isViewKey(v.key)).toBe(true)
  })
})

describe('resolveView: wat er op het scherm komt (T6)', () => {
  it.each([undefined, null, '', 'tijdlijn', 42, '__proto__', 'MINDMAP', {}, 'x'.repeat(10_000)])(
    'een onbekende of ontbrekende waarde (%s) geeft de mindmap, zonder log',
    (value) => {
      const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
      expect(resolveView(value, withBoom)).toBe('mindmap')
      for (const s of spies) expect(s).not.toHaveBeenCalled()
    },
  )

  it("'kaarten' staat in de allowlist maar niet in een register zonder die weergave: de mindmap, en de waarde blijft onaangeroerd", () => {
    expect(resolveView('kaarten', withBoom)).toBe('mindmap')
    expect(resolveView('kaarten', VIEWS)).toBe('kaarten')
    expect(resolveView('tabel', withBoom)).toBe('mindmap')
  })

  it('een geldige, geregistreerde sleutel geeft die sleutel', () => {
    expect(resolveView('boom', withBoom)).toBe('boom')
    expect(resolveView('mindmap', withBoom)).toBe('mindmap')
  })

  it('ook zonder de mindmap in de lijst is het resultaat de standaard', () => {
    expect(resolveView('boom', [])).toBe('mindmap')
  })
})
