// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { loadConfigFromFile } from 'vite'
import { fileURLToPath } from 'node:url'
import { laadSecurityHeaders } from '../../../scripts/security-headers.mjs'

/*
 * #179: de app staat op https://app.binnenzak.be/signaleringsplan/ (B-23, shell.md §1.1). De deploy
 * uploadt dist/ in de root; de build moet dus in dist/signaleringsplan/ landen, met assets die naar
 * /signaleringsplan/ verwijzen en zonder SPA-fallback (B-50).
 *
 * Waarom de config via loadConfigFromFile en niet met een import: vite.config.ts gebruikt node-API's,
 * en tsconfig.app.json (DOM, geen node-types) zou die bij `tsc -b` anders mee typecontroleren.
 * Waarom de node-omgeving: Vite laadt esbuild, en dat werkt niet in jsdom (zie apps/site).
 */

const appRoot = fileURLToPath(new URL('..', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url))

async function laad(env: Record<string, string | undefined> = {}) {
  const vorige = { ...process.env }
  Object.assign(process.env, env)
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]
  try {
    const geladen = await loadConfigFromFile({ command: 'build', mode: 'production' }, `${appRoot}vite.config.ts`, appRoot, 'silent')
    if (!geladen) throw new Error('vite.config.ts niet gevonden')
    return geladen.config
  } finally {
    process.env = vorige
  }
}

describe('vite.config.ts van Signaleringsplan (#179)', () => {
  it('bouwt naar dist/signaleringsplan/ in de root van de repo, dat de deploy uploadt', async () => {
    const config = await laad({ BINNENZAK_OUTDIR: undefined })
    expect(config.build?.outDir).toBe(`${repoRoot}dist/signaleringsplan`)
    // emptyOutDir maakt alleen de eigen submap leeg, nooit dist/ van Gezinsplan.
    expect(config.build?.emptyOutDir).toBe(true)
  })

  it('assets verwijzen naar /signaleringsplan/ en er is geen SPA-fallback (B-50)', async () => {
    const config = await laad()
    expect(config.base).toBe('/signaleringsplan/')
    expect(config.appType).toBe('mpa')
  })

  it('vite preview geeft de security-headers van hosting/security-headers.json, zoals Gezinsplan', async () => {
    const config = await laad()
    expect(config.preview?.headers).toEqual(laadSecurityHeaders().headers)
  })
})
