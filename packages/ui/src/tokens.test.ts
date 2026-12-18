import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// Direct van schijf: Vitest maakt geïmporteerde CSS standaard leeg.
const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
const vars = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]))

const blockAfter = (marker: string) => {
  const start = css.indexOf(marker)
  if (start < 0) throw new Error(`niet gevonden: ${marker}`)
  return css.slice(start, css.indexOf('}', start))
}

const light = vars(blockAfter(':root {'))
const darkMedia = vars(blockAfter(":root:not([data-theme='light']) {"))
const darkForced = vars(blockAfter(":root[data-theme='dark'] {"))

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// Elke tekstkleur op elk vlak waarop ze in de app voorkomt (WCAG 1.4.3).
const PAIRS: [string, string][] = [
  ...['ink', 'ink-2', 'ink-3', 'accent', 'danger'].flatMap((fg) => ['paper', 'ground', 'sunken', 'hover', 'hover-2'].map((bg): [string, string] => [fg, bg])),
  ['ink', 'flash'],
  ['success', 'paper'],
  ['danger', 'danger-bg'],
  ['on-ink', 'ink'],
  ['on-ink', 'ink-hover'],
  ['accent-on-ink', 'ink'],
  ['on-ink', 'ink-2'],
]

// Het pictogram op een tegel van de launcher (#106, shell.md §5.1): --on-voering op de appkleur.
// Geen tekst (de naam staat ernaast in de teksttokens), dus WCAG 1.4.11: minstens 3:1.
// De appkleur zelf haalt in licht geen 3:1 tegen de pagina; daarom is het vlak decoratief.
const ICON_PAIRS: [string, string][] = ['voering', 'app-mint', 'app-paars', 'app-amber'].map((bg): [string, string] => ['on-voering', bg])

describe('tokens', () => {
  it('leest de echte stylesheet', () => {
    expect(Object.keys(light).length).toBeGreaterThan(15)
  })

  it('heeft twee identieke donkere blokken (voorkeur van het toestel en data-theme)', () => {
    expect(darkMedia).toEqual(darkForced)
    expect(Object.keys(darkForced).sort()).toEqual(Object.keys(light).filter((k) => k in darkForced).sort())
  })

  it('het briefje van het merkteken is wit en staat niet in de donkere blokken', () => {
    expect(light.briefje).toBe('#ffffff')
    expect(lum(light.briefje)).toBe(1)
    expect('briefje' in darkMedia || 'briefje' in darkForced).toBe(false)
  })

  for (const [name, theme] of [['licht', light], ['donker', { ...light, ...darkForced }]] as const) {
    describe(`thema ${name}`, () => {
      for (const [fg, bg] of PAIRS) {
        it(`${fg} op ${bg} haalt 4,5:1`, () => {
          expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(4.5)
        })
      }
      for (const [fg, bg] of ICON_PAIRS) {
        it(`pictogram ${fg} op ${bg} haalt 3:1 (WCAG 1.4.11)`, () => {
          expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(3)
        })
      }
    })
  }
})

// Fasetonen van Signaleringsplan (#182, spec signaleringsplan.md §7.2): de afdrukkleuren. Het blad is altijd licht.
describe('fasetonen en afdrukkleuren (Signaleringsplan)', () => {
  const TONEN = ['groen', 'oranje', 'rood', 'blauw', 'paars', 'grijs']
  // `--sheet-ink` is een drieletterige hex (#222): voor de rekenfunctie naar zes letters.
  const zes = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex)
  const tokens = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\s*;/gi)].map((m) => [m[1], zes(m[2].toLowerCase())]))

  it('heeft rand, vlak en donkere rand voor elke toon', () => {
    for (const t of TONEN) for (const k of [`fase-${t}`, `fase-${t}-vlak`, `fase-${t}-donker`]) expect(tokens[k], k).toMatch(/^#[0-9a-f]{6}$/)
  })

  for (const toon of TONEN) {
    it(`${toon}: tekst op het vlak en op wit haalt 4,5:1 in de afdrukkleuren`, () => {
      expect(contrast(tokens['sheet-ink'], tokens[`fase-${toon}-vlak`])).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens['sheet-ink'], tokens['sheet-bg'])).toBeGreaterThanOrEqual(4.5)
    })
    it(`${toon}: witte tekst op de kleur van de kopband haalt 4,5:1`, () => {
      expect(contrast('#ffffff', tokens[`fase-${toon}`])).toBeGreaterThanOrEqual(4.5)
    })
    it(`${toon}: de rand haalt 3:1 op wit en op het vlak (WCAG 1.4.11)`, () => {
      expect(contrast(tokens[`fase-${toon}`], tokens['sheet-bg'])).toBeGreaterThanOrEqual(3)
      expect(contrast(tokens[`fase-${toon}`], tokens[`fase-${toon}-vlak`])).toBeGreaterThanOrEqual(3)
    })
    it(`${toon}: de rand in het donkere thema haalt 3:1 op het donkere papier`, () => {
      expect(contrast(tokens[`fase-${toon}-donker`], darkForced.paper)).toBeGreaterThanOrEqual(3)
    })
  }
})

