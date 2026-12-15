import { describe, expect, it } from 'vitest'

// #106 (AC deel 1), ADR-0001: de shell heeft geen netwerkcode. Een tweede vangnet naast de
// ESLint-regel (eslint.config.js) en de privacy-guard; de CSP blijft de echte grens.
// Uitzondering later alleen voor src/session/ (#107, shell.md §4.1).
describe('geen netwerkcode in apps/shell/src', () => {
  const bronnen = import.meta.glob<string>(['./**/*.{ts,tsx,css,json}', '!./session/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  })

  it('leest echt de bronbestanden', () => {
    expect(Object.keys(bronnen).length).toBeGreaterThan(8)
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
