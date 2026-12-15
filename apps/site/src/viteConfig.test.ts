import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import config from '../vite.config'

// T13, deel vite.config.ts (spec website §4.4, #110). Apart van pages.test.ts: dit bestand laadt
// Vite (en dus esbuild), en dat werkt alleen in de node-omgeving.

const SITE = new URL('..', import.meta.url)
const bestanden = readdirSync(SITE).filter((n) => n.endsWith('.html')).sort()

describe('vite.config.ts van de site', () => {
  it('de input bevat elke pagina uit apps/site en niets anders', () => {
    const input = (config.build?.rollupOptions?.input ?? {}) as Record<string, string>
    expect(Object.values(input).map((p) => p.split(/[\\/]/).pop()).sort()).toEqual(bestanden)
  })

  it('inlinet niets en zet geen modulepreload (site-guard S6, S7, S12)', () => {
    expect(config.build?.assetsInlineLimit).toBe(0)
    expect(config.build?.modulePreload).toBe(false)
    expect(config.build?.outDir).toBe('dist')
    expect(config.base).toBe('/')
  })

  it('vite preview geeft de headers van hosting/site-security-headers.json', () => {
    const headers = config.preview?.headers as Record<string, string>
    expect(headers['Content-Security-Policy']).toMatch(/^default-src 'none'; script-src 'none';/)
  })
})
