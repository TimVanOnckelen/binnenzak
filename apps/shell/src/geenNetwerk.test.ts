import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { APPS } from './apps'
import { Tiles } from './Tiles'
import { cleanup, render } from './test/render'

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

// #186 (AC 5), ADR-0001: een tegel tonen raakt het netwerk niet, in geen enkele status. Hier en
// niet in Tiles.test.tsx: dit is het enige bestand dat de bronscan hierboven uitsluit, en een
// netwerk-API bespioneren vraagt haar naam.
describe('geen netwerkverzoek bij het tonen van de tegels', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('actief, niet-in-abonnement, binnenkort en alleen lezen: geen fetch, XHR, beacon of WebSocket', () => {
    // Alles via vi.stubGlobal: de ESLint-regel van de shell laat alleen dat toe in tests, zodat een
    // test geen echte netwerk-API aanspreekt. Een stub die toch aangeroepen wordt, doet niets.
    const spies = { fetch: vi.fn(), XMLHttpRequest: vi.fn(), WebSocket: vi.fn(), EventSource: vi.fn() }
    for (const [naam, spy] of Object.entries(spies)) vi.stubGlobal(naam, spy)
    const beacon = vi.fn()
    // Een navigator met een bespioneerde beacon; de rest erft van de echte navigator.
    vi.stubGlobal('navigator', Object.create(navigator, { sendBeacon: { value: beacon } }))
    try {
      const signaleringsplan = APPS.find((a) => a.id === 'signaleringsplan')!
      const renders = [
        render(createElement(Tiles, { apps: APPS, status: () => 'actief' as const })),
        render(createElement(Tiles, { apps: APPS, status: () => 'niet-in-abonnement' as const })),
        render(createElement(Tiles, { apps: [{ ...signaleringsplan, beschikbaar: false }] })),
        render(createElement(Tiles, { apps: APPS, alleenLezen: true })),
      ]
      for (const { container } of renders) {
        expect(container.querySelector('li[data-app="signaleringsplan"]')).not.toBeNull()
        // Geen element dat zelf iets laadt: geen afbeelding, stylesheet, bron of externe SVG-verwijzing.
        expect(container.querySelector('img, link, [src], [srcset], use, image')).toBeNull()
      }
      for (const spy of Object.values(spies)) expect(spy).not.toHaveBeenCalled()
      expect(beacon).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
