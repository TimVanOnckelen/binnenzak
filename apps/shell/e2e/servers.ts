import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/*
 * Eigen `vite preview`-servers voor de tests die een server moeten wisselen op dezelfde origin
 * (#108: V5, S5, S6). Waarom zelf starten: de opslag van de browser hoort bij de origin
 * (http://localhost:<poort>). Alleen door op dezelfde poort eerst de oude en dan de nieuwe build te
 * serveren, test je de echte overgang van Gezinsplan op / naar /gezinsplan/.
 * Alles lokaal: geen verzoek buiten localhost.
 */

export const SHELL_DIR = fileURLToPath(new URL('..', import.meta.url))
export const GEZINSPLAN_DIR = resolve(SHELL_DIR, '..', 'gezinsplan')
export const REPO = resolve(SHELL_DIR, '..', '..')
/** De oude build (Gezinsplan met base /), gemaakt door de webServer in playwright.config.ts. */
export const DIST_OUD = resolve(REPO, 'node_modules', '.tmp', 'dist-oud')
/** De nieuwe, samengevoegde build (launcher, Gezinsplan op /gezinsplan/, sw.js). */
export const DIST_NIEUW = resolve(REPO, 'dist')

/** Een vrije poort op localhost. */
export function vrijePoort(): Promise<number> {
  return new Promise((ok, fout) => {
    const s = createServer()
    s.once('error', fout)
    s.listen(0, '127.0.0.1', () => {
      const adres = s.address()
      const poort = typeof adres === 'object' && adres ? adres.port : 0
      s.close(() => ok(poort))
    })
  })
}

export interface Preview {
  url: string
  stop: () => Promise<void>
}

/**
 * Start `vite preview` van `outDir`, met de config van de app in `cwd` (headers, headers per pad,
 * appType mpa). `base` alleen voor de oude build.
 */
export async function startPreview({ cwd, outDir, poort, base }: { cwd: string; outDir: string; poort: number; base?: string }): Promise<Preview> {
  const args = ['vite', 'preview', '--outDir', outDir, '--port', String(poort), '--strictPort', '--bypass-lock', '--host', 'localhost']
  if (base) args.push('--base', base)
  const proces: ChildProcess = spawn('npx', args, { cwd, stdio: 'ignore', detached: true })
  const url = `http://localhost:${poort}`
  const tot = Date.now() + 30_000
  for (;;) {
    if (proces.exitCode !== null) throw new Error(`vite preview stopte meteen (exit ${proces.exitCode})`)
    try {
      await fetch(`${url}/`, { method: 'HEAD' })
      break
    } catch {
      if (Date.now() > tot) throw new Error('vite preview start niet')
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  return {
    url,
    stop: async () => {
      if (proces.exitCode !== null) return
      const klaar = new Promise((r) => proces.once('exit', r))
      // De hele procesgroep: npx start zelf nog een node-proces.
      try {
        process.kill(-proces.pid!, 'SIGTERM')
      } catch {
        // Al gestopt.
      }
      await klaar
    },
  }
}

/**
 * Een kopie van de nieuwe build met een andere sw.js (S5: een volgende deploy). Alleen het build-ID
 * verschilt, en dus ook de cachenaam, zoals bij een echte nieuwe build; de rest is gelijk.
 * Geeft het nieuwe build-ID terug.
 */
export function kopieMetAndereWorker(doel: string): { dir: string; buildId: string } {
  rmSync(doel, { recursive: true, force: true })
  cpSync(DIST_NIEUW, doel, { recursive: true })
  const pad = resolve(doel, 'sw.js')
  const sw = readFileSync(pad, 'utf8')
  const oud = /var BUILD_ID = "([0-9a-f]{64})"/.exec(sw)
  if (!oud) throw new Error('BUILD_ID niet gevonden in dist/sw.js')
  const buildId = oud[1].startsWith('0') ? `1${oud[1].slice(1)}` : `0${oud[1].slice(1)}`
  writeFileSync(pad, sw.replace(oud[0], `var BUILD_ID = "${buildId}"`))
  return { dir: doel, buildId }
}

/** Het build-ID uit een sw.js (voor de verwachte cachenaam). */
export function buildIdVan(dir: string): string {
  const m = /var BUILD_ID = "([0-9a-f]{64})"/.exec(readFileSync(resolve(dir, 'sw.js'), 'utf8'))
  if (!m) throw new Error('BUILD_ID niet gevonden')
  return m[1]
}
