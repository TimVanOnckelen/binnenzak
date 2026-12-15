import { describe, expect, it } from 'vitest'
import css from './app.css?raw'
import html from '../index.html?raw'
import favicon from '../public/favicon.svg?raw'

// #134: huisstijl. Favicon en app-icoon komen uit de eigen build (ADR-0001, geen extern domein).
const publiek = Object.keys(import.meta.glob('../public/**/*', { query: '?url', import: 'default' }))
const bestaat = (f: string) => publiek.includes(`../public/${f}`)

describe('favicon en app-icoon', () => {
  it('index.html verwijst naar de eigen favicon en het Apple touch icon, zonder vite.svg', () => {
    expect(html).toContain('rel="icon" type="image/svg+xml" href="/favicon.svg"')
    expect(html).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"')
    expect(html).not.toContain('vite.svg')
    expect(bestaat('vite.svg')).toBe(false)
  })

  it('de iconen staan in public/ (dus in de build), ook de PWA-iconen', () => {
    for (const f of ['favicon.svg', 'apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png']) {
      expect(bestaat(f), f).toBe(true)
    }
  })

  it('verwijst nergens naar een extern domein', () => {
    const links = html.match(/<link[^>]*>/g) ?? []
    for (const l of links) expect(l).not.toMatch(/https?:\/\//)
    expect(favicon).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/)
  })

  it('gebruikt paden die Vite met base meeneemt (geen relatieve ../ of vaste host)', () => {
    expect(html).not.toMatch(/href="(\.\.|https?:)/)
  })
})

describe('meldingen en weergaveknoppen in de stylesheet', () => {
  it('geen melding heeft een vaste positie (die kan de werkbalk bedekken)', () => {
    expect(css).not.toMatch(/\.toast/)
    expect(css).not.toMatch(/\.notice[^{}]*\{[^}]*position:\s*(fixed|absolute)/)
  })

  it('de actieve weergaveknop verschilt ook zonder kleur (vet en rand)', () => {
    expect(css).toMatch(/\.tabs button\[aria-pressed='true'\]\s*\{[^}]*font-weight:\s*600[^}]*border-color/)
  })

  it('de weergaveknoppen zijn minstens 24x24 px', () => {
    expect(css).toMatch(/\.tabs button\s*\{[^}]*min-height:\s*(2[4-9]|[3-9]\d)px[^}]*min-width:\s*24px/)
  })
})
