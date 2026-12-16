import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// #173, ADR-0001: @binnenzak/export krijgt de volledige plan-inhoud binnen (sheetOps,
// buildDossierPdf) en mag die nergens heen sturen. De privacy-guard ziet alleen externe
// hostnamen; een fetch naar dezelfde origin of een dynamische URL zou hij missen. Daarom dit
// tweede vangnet naast de ESLint-regel (eslint.config.js), zoals apps/shell/src/geenNetwerk.test.ts.
// De CSP blijft de echte grens. Waarom node:fs en geen import.meta.glob: dit pakket heeft
// bewust geen vite/client-types, en de test draait toch in Node (jsdom). import.meta.dirname
// i.p.v. new URL(): onder jsdom is URL die van jsdom, en die kent fileURLToPath niet.
const srcDir = import.meta.dirname

function bronbestanden(map: string): string[] {
  return readdirSync(map, { withFileTypes: true }).flatMap((item) => {
    const pad = join(map, item.name)
    if (item.isDirectory()) return bronbestanden(pad)
    return /\.(?:ts|tsx|css|json)$/.test(item.name) ? [pad] : []
  })
}

describe('geen netwerkcode in packages/export/src', () => {
  const bronnen = Object.fromEntries(
    bronbestanden(srcDir).map((pad) => [relative(srcDir, pad), readFileSync(pad, 'utf8')]),
  )

  it('leest echt de bronbestanden', () => {
    expect(Object.keys(bronnen)).toEqual(expect.arrayContaining(['dossierPdf.ts', 'pdfWriter.ts', 'sheetToPdf.ts', 'pageRule.ts']))
  })

  it.each([
    ['fetch(', /\bfetch\s*\(/],
    ['XMLHttpRequest', /XMLHttpRequest/],
    ['sendBeacon', /sendBeacon/],
    ['WebSocket', /WebSocket/],
    ['EventSource', /EventSource/],
    ['een absolute URL', /\b(?:https?|wss?):\/\//i],
    ['een protocol-relatieve URL in een string', /['"`]\/\/[a-z0-9]/i],
    ['import() met een URL', /import\(\s*['"`](?:https?:|\/\/)/i],
  ])('bevat geen %s', (_naam, patroon) => {
    const treffers = Object.entries(bronnen)
      .filter(([pad]) => !pad.endsWith('geenNetwerk.test.ts'))
      .filter(([, bron]) => patroon.test(bron))
      .map(([pad]) => pad)
    expect(treffers).toEqual([])
  })
})
