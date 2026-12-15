import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// WCAG 2.4.7 en 1.4.11 (#110, review toegankelijkheid). De focusring moet 3:1 halen tegen het
// vlak eromheen. Op het gewone vlak (paper) doet --focus dat. In .blok-donker is het vlak --ink,
// en in het donkere thema is --ink licht (#e9edf3) en --focus ook (#8fb0ff): ongeveer 1,9:1, de
// ring is dan bijna onzichtbaar. Daarom krijgt .blok-donker een eigen focuskleur (--on-ink), en
// hier staat het bewijs voor beide thema's.

// Direct van schijf: Vitest maakt geïmporteerde CSS standaard leeg.
const tokens = readFileSync(new URL('../../../packages/ui/src/tokens.css', import.meta.url), 'utf8')
const site = readFileSync(new URL('./site.css', import.meta.url), 'utf8')

const vars = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]))
const blokNa = (css: string, marker: string) => {
  const start = css.indexOf(marker)
  if (start < 0) throw new Error(`niet gevonden: ${marker}`)
  return css.slice(start, css.indexOf('}', start))
}
const licht = vars(blokNa(tokens, ':root {'))
const donker = { ...licht, ...vars(blokNa(tokens, ":root[data-theme='dark'] {")) }

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** De token in `outline` of `outline-color` van de regel met precies deze selector. */
const focusToken = (selector: string) => {
  const blok = blokNa(site, `${selector} {`)
  const m = blok.match(/outline(?:-color)?:[^;]*var\(--([\w-]+)\)/)
  if (!m) throw new Error(`geen outline met token in ${selector}`)
  return m[1]
}

describe('focusring van de site (WCAG 2.4.7, 1.4.11)', () => {
  const regels: [string, string][] = [
    ['a:focus-visible,\n.knop:focus-visible', 'paper'],
    ['.blok-donker a:focus-visible,\n.blok-donker .knop:focus-visible', 'ink'],
  ]

  for (const [naam, thema] of [['licht', licht], ['donker', donker]] as const) {
    describe(`thema ${naam}`, () => {
      it.each(regels)('%s haalt 3:1 tegen %s', (selector, vlak) => {
        expect(contrast(thema[focusToken(selector)], thema[vlak])).toBeGreaterThanOrEqual(3)
      })
    })
  }

  it('het probleem dat .blok-donker oplost bestaat echt: --focus op --ink is te zwak in het donkere thema', () => {
    expect(contrast(donker.focus, donker.ink)).toBeLessThan(3)
  })
})
