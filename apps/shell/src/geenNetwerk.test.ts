import { describe, expect, it } from 'vitest'

// #106 (AC deel 1), ADR-0001: de shell heeft geen netwerkcode. Een tweede vangnet naast de
// ESLint-regel (eslint.config.js) en de privacy-guard; de CSP blijft de echte grens.
// #107 deel 3: ook src/session/ heeft nog geen netwerkcode (alleen lezen van de gecachete token).
// Deel 2 (na #21) beperkt de uitzondering tot één bestand in src/session/, met een eigen review.
describe('geen netwerkcode in apps/shell/src', () => {
  const bronnen = import.meta.glob<string>(['./**/*.{ts,tsx,css,json}'], {
    query: '?raw',
    import: 'default',
    eager: true,
  })

  it('leest echt de bronbestanden, ook die van src/session/', () => {
    expect(Object.keys(bronnen).length).toBeGreaterThan(8)
    expect(Object.keys(bronnen)).toContain('./session/licentie.ts')
  })

  it.each([
    ['fetchLicenseToken', /\bfetchLicenseToken\b/],
    ['createLicenseSession', /\bcreateLicenseSession\b/],
    ['LICENSE_API_BASE', /\bLICENSE_API_BASE\b/],
    ['MSAL', /@azure\/msal|msal-browser|PublicClientApplication/i],
  ])('#107 deel 3: gebruikt geen %s (aanmelden en ophalen komen pas na #21)', (_naam, patroon) => {
    const treffers = Object.entries(bronnen)
      .filter(([pad]) => !pad.endsWith('geenNetwerk.test.ts') && !/\.test\.tsx?$/.test(pad))
      .filter(([, bron]) => patroon.test(bron))
      .map(([pad]) => pad)
    expect(treffers).toEqual([])
  })

  it.each([
    ['fetch(', /\bfetch\s*\(/],
    ['XMLHttpRequest', /XMLHttpRequest/],
    ['sendBeacon', /sendBeacon/],
    ['WebSocket', /WebSocket/],
    ['EventSource', /EventSource/],
    ['een absolute URL', /\b(?:https?|wss?):\/\//i, 'buiten tests'],
    ['een protocol-relatieve URL in een string', /['"`]\/\/[a-z0-9]/i, 'buiten tests'],
    ['import() met een URL', /import\(\s*['"`](?:https?:|\/\/)/i],
  ])('bevat geen %s', (_naam, patroon, bereik?: string) => {
    const treffers = Object.entries(bronnen)
      .filter(([pad]) => !pad.endsWith('geenNetwerk.test.ts'))
      // #108 (B-51): doorverwijzing.test.ts moet vijandige URL's als invoer gebruiken
      // (`?sessie=https://…`, `//evil…`) om te bewijzen dat er geen open redirect is. Een URL als
      // tekst in een test is geen netwerkcode en komt niet in de build (zoals isBronPad in de
      // privacy-guard). Netwerkaanroepen (fetch, XMLHttpRequest, …) blijven ook in tests verboden.
      .filter(([pad]) => bereik !== 'buiten tests' || !/\.test\.tsx?$/.test(pad))
      .filter(([, bron]) => patroon.test(bron))
      .map(([pad]) => pad)
    expect(treffers).toEqual([])
  })
})
