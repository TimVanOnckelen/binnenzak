import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadDeviceConfig, resolveOutDir } from './buildDeviceConfig'

// #13: config.json wordt bij de build gelezen (geen runtime-fetch, ADR-0002 en §8.1). Een
// ongeldige config laat de build falen in plaats van stil `personal` te bouwen.

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'binnenzak-config-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const write = (name: string, content: string) => {
  const p = join(root, name)
  writeFileSync(p, content)
  return p
}

describe('loadDeviceConfig', () => {
  it('zonder config.json: personal, define null', () => {
    const c = loadDeviceConfig({ repoRoot: root, env: {} })
    expect(c.policy.mode).toBe('personal')
    expect(c.policy.source).toBe('default')
    expect(c.path).toBeNull()
    expect(JSON.parse(c.define)).toBeNull()
  })

  it('leest config.json in de root van de repo', () => {
    write('config.json', '{ "deviceMode": "shared", "idleTimeoutMinutes": 10 }')
    const c = loadDeviceConfig({ repoRoot: root, env: {} })
    expect(c.policy).toEqual({ mode: 'shared', idleTimeoutMs: 600_000, source: 'organisatie-config' })
    expect(JSON.parse(c.define)).toEqual({ deviceMode: 'shared', idleTimeoutMinutes: 10 })
  })

  it('verdraagt een BOM (Kladblok op Windows)', () => {
    write('config.json', '\uFEFF{ "deviceMode": "shared" }')
    expect(loadDeviceConfig({ repoRoot: root, env: {} }).policy.mode).toBe('shared')
  })

  it('neemt het pad uit BINNENZAK_CONFIG, relatief aan de werkmap', () => {
    mkdirSync(join(root, 'it'))
    write('it/gedeeld.json', '{ "deviceMode": "shared" }')
    const c = loadDeviceConfig({ repoRoot: '/nergens', env: { BINNENZAK_CONFIG: 'it/gedeeld.json' }, cwd: root })
    expect(c.policy.mode).toBe('shared')
  })

  it('faalt als BINNENZAK_CONFIG naar een bestand wijst dat niet bestaat', () => {
    expect(() => loadDeviceConfig({ repoRoot: root, env: { BINNENZAK_CONFIG: join(root, 'weg.json') } })).toThrow(/niet gevonden/)
  })

  it.each([
    ['geen JSON', '{ deviceMode: shared }', /geen geldige JSON/],
    ['een tikfout', '{ "devicemode": "shared" }', /onbekend veld/],
    ['een ongeldige modus', '{ "deviceMode": "Shared" }', /exact "personal" of "shared"/],
    ['een te grote timeout', '{ "deviceMode": "shared", "idleTimeoutMinutes": 500 }', /geheel getal/],
    ['een leeg bestand', '', /geen geldige JSON/],
  ])('laat de build falen bij %s', (_naam, inhoud, boodschap) => {
    write('config.json', inhoud)
    expect(() => loadDeviceConfig({ repoRoot: root, env: {} })).toThrow(boodschap)
  })

  it('weigert een bestand groter dan 64 KB', () => {
    write('config.json', `{ "deviceMode": "shared", "$comment": "${'x'.repeat(70_000)}" }`)
    expect(() => loadDeviceConfig({ repoRoot: root, env: {} })).toThrow(/te groot/)
  })
})

describe('resolveOutDir', () => {
  it('standaard dist/ in de root van de repo', () => {
    expect(resolveOutDir(root, {})).toBe(join(root, 'dist'))
  })

  it('een eigen map binnen de repo', () => {
    expect(resolveOutDir(root, { BINNENZAK_OUTDIR: 'node_modules/.tmp/dist-gedeeld' }, root)).toBe(join(root, 'node_modules/.tmp/dist-gedeeld'))
  })

  it.each([['/tmp/elders'], ['..'], ['.'], ['apps/..']])('weigert %s: emptyOutDir zou daar alles wissen', (dir) => {
    expect(() => resolveOutDir(root, { BINNENZAK_OUTDIR: dir }, root)).toThrow(/BINNENZAK_OUTDIR/)
  })
})

describe('de bestanden in de repo', () => {
  const repoRoot = join(import.meta.dirname, '../../..')
  it.each([['docs/it/config.voorbeeld.json'], ['apps/gezinsplan/e2e/fixtures/config.gedeeld.json'], ['apps/shell/e2e/fixtures/config.gedeeld.json']])('%s is een geldige gedeelde config', (pad) => {
    const c = loadDeviceConfig({ repoRoot: '/nergens', env: { BINNENZAK_CONFIG: pad }, cwd: repoRoot })
    expect(c.policy).toEqual({ mode: 'shared', idleTimeoutMs: 15 * 60_000, source: 'organisatie-config' })
  })

  it('de repo zelf heeft geen config.json: wij bouwen personal', () => {
    expect(loadDeviceConfig({ repoRoot, env: {} }).policy.mode).toBe('personal')
  })
})

describe('resolveOutDir met een eigen standaardmap (#106, de shell)', () => {
  it('geeft de standaardmap zonder BINNENZAK_OUTDIR, en controleert de override zoals altijd', () => {
    const root = '/repo'
    expect(resolveOutDir(root, {}, root, '/repo/apps/shell/dist')).toBe('/repo/apps/shell/dist')
    expect(() => resolveOutDir(root, { BINNENZAK_OUTDIR: '..' }, root, '/repo/apps/shell/dist')).toThrow(/BINNENZAK_OUTDIR/)
  })
})
