/*
 * De toestelmodus van een organisatie bij de build lezen (#13, ADR-0007).
 *
 * Waarom bij de build en niet in de browser: een runtime-`fetch('/config.json')` vraagt
 * `connect-src 'self'`, en dat sluiten ADR-0002 en architectuur §8.1 bewust uit. Dezelfde CSP
 * zit ook als meta-tag in de build, dus een zelfhoster kan ze niet versoepelen zonder opnieuw te
 * bouwen. Een runtime-config zou een nieuwe ADR vragen.
 *
 * Waarom een ongeldige config de build laat falen: een stille terugval op `personal` laat op een
 * gedeelde pc inhoud staan terwijl IT denkt dat dat niet zo is.
 *
 * Relatieve import van core (en niet `@binnenzak/core`): Vite bundelt alleen relatieve imports
 * mee in de config; het pakket exporteert TypeScript zonder extensies, wat Node niet kan laden.
 *
 * Waarom in packages/core/node/ en niet in een app (#106): de shell en Gezinsplan lezen dezelfde
 * config.json, en een kopie per app zou op een gedeelde pc twee verschillende modi kunnen bouwen.
 * De map ligt buiten src/: deze code gebruikt node:fs en hoort nooit in een bundle voor de browser.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { DeviceConfigError, parseDeviceConfig, type DevicePolicy } from '../src/devicePolicy'

type Env = Record<string, string | undefined>

/** Een config is een paar regels; alles boven 64 KB is een vergissing of iets anders. */
const MAX_BYTES = 64 * 1024

export interface BuildDeviceConfig {
  /** De waarde voor Vite `define`: JSON van de genormaliseerde config, of `null` zonder config. */
  define: string
  policy: DevicePolicy
  /** Het gelezen bestand, of null als er geen is. */
  path: string | null
}

export function loadDeviceConfig(opts: { repoRoot: string; env: Env; cwd?: string }): BuildDeviceConfig {
  const explicit = opts.env.BINNENZAK_CONFIG?.trim()
  const path = explicit ? resolve(opts.cwd ?? process.cwd(), explicit) : resolve(opts.repoRoot, 'config.json')
  if (!existsSync(path)) {
    // Een uitdrukkelijk pad dat niet bestaat, is een fout: anders bouwt een tikfout in de CI stil personal.
    if (explicit) throw new Error(`BINNENZAK_CONFIG: ${path} niet gevonden.`)
    const policy = parseDeviceConfig(undefined)
    return { define: 'null', policy, path: null }
  }
  if (statSync(path).size > MAX_BYTES) throw new Error(`${path} is te groot (meer dan 64 KB) voor een config.json.`)

  let json: unknown
  try {
    json = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    // De boodschap van JSON.parse citeert de inhoud; die zetten we niet in het build-log.
    throw new Error(`${path} is geen geldige JSON.`)
  }
  let policy: DevicePolicy
  try {
    policy = parseDeviceConfig(json)
  } catch (error) {
    if (error instanceof DeviceConfigError) throw new Error(`${path}: ${error.message}`)
    throw error
  }
  const normalized = { deviceMode: policy.mode, idleTimeoutMinutes: policy.idleTimeoutMs / 60_000 }
  return { define: JSON.stringify(normalized), policy, path }
}

/**
 * Waar de build landt. Standaard `dist/` in de root (deploy, privacy-guard, reproduceerbaarheid).
 * `BINNENZAK_OUTDIR` dient voor de tweede e2e-build (#13).
 * `fallback`: de map zonder BINNENZAK_OUTDIR. Sinds #108 bouwt Gezinsplan naar dist/gezinsplan/ en
 * de shell naar dist/ (de samengevoegde deploy, shell.md §1.1).
 * Waarom de controle: de build zet `emptyOutDir` aan, dus een verkeerde waarde (`..`, `/`) zou
 * een hele map wissen. Alleen een submap van de repo is toegelaten.
 */
export function resolveOutDir(repoRoot: string, env: Env, cwd: string = process.cwd(), fallback: string = resolve(repoRoot, 'dist')): string {
  const raw = env.BINNENZAK_OUTDIR?.trim()
  if (!raw) return fallback
  const dir = resolve(cwd, raw)
  const rel = relative(resolve(repoRoot), dir)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('BINNENZAK_OUTDIR moet een submap van de repo zijn.')
  }
  return dir
}
