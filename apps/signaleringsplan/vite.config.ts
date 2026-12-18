import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { laadSecurityHeaders } from '../../scripts/security-headers.mjs'
import { cspMeta } from '../../scripts/vite-csp-meta.mjs'
import { loadDeviceConfig, resolveOutDir } from '../../packages/core/node/buildDeviceConfig'

const securityHeaders = laadSecurityHeaders()
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const appDist = fileURLToPath(new URL('./dist', import.meta.url))

// Dezelfde toestelconfig als Gezinsplan en de shell (#13, ADR-0007), gelezen bij de build. Een
// ongeldige config laat de build falen in plaats van stil `personal` te bouwen.
const deviceConfig = loadDeviceConfig({ repoRoot, env: process.env })
if (deviceConfig.path) console.info(`Toestelmodus: ${deviceConfig.policy.mode} (uit ${deviceConfig.path})`)

// Appversie en build-hash voor het diagnoserapport (#178, zoals Gezinsplan #30). Geen inhoud en geen
// persoonsgegevens: alleen het versienummer en de korte commit-hash. Zonder git wordt het 'onbekend'.
const appVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version as string
const buildHash = (() => {
  try {
    return execSync('git rev-parse --short=8 HEAD', { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'onbekend'
  }
})()

// https://vite.dev/config/
export default defineConfig({
  // Dezelfde meta-CSP als Gezinsplan en de shell (scripts/vite-csp-meta.mjs): één bron, zodat de
  // tweede laag in elke app op deze origin even streng is (shell.md §8, ADR-0001).
  plugins: [react(), cspMeta(securityHeaders)],
  // Het pad waarop de app later staat (shell.md §1). Zo verwijzen de assets in de build al naar
  // /signaleringsplan/ en hoeft #108 alleen de map te verplaatsen.
  base: '/signaleringsplan/',
  // Geen client-side routes en geen SPA-fallback, zoals de shell: een onbekend pad geeft een 404.
  appType: 'mpa',
  define: {
    __BINNENZAK_DEVICE_POLICY__: deviceConfig.define,
    __BINNENZAK_VERSION__: JSON.stringify(appVersion),
    __BINNENZAK_BUILD__: JSON.stringify(buildHash),
  },
  build: {
    // Waarom apps/signaleringsplan/dist en niet dist/signaleringsplan/ (afwijking van de issuetekst,
    // te bevestigen door de PO): Gezinsplan bouwt tot #108 naar dist/ met emptyOutDir, en deploy.yml
    // uploadt heel dist/ naar productie. Een skelet zou zo live gaan, en de volgorde van de
    // workspace-builds zou bepalen of de map blijft bestaan. Zoals de shell (#106) tot #108.
    // BINNENZAK_OUTDIR alleen voor een tweede build in de modus `shared` (e2e), zoals de shell.
    outDir: resolveOutDir(repoRoot, process.env, process.cwd(), appDist),
    emptyOutDir: true,
    // Geen polyfill voor modulepreload: die roept `fetch` aan, en de app bevat bewust geen
    // netwerkcode (privacy-guard, ESLint). Elke browser die binnenzak ondersteunt, kent het zelf.
    modulePreload: { polyfill: false },
  },
  // Dezelfde security-headers als Bunny (hosting/security-headers.json), zoals Gezinsplan.
  preview: {
    headers: securityHeaders.headers,
  },
  test: {
    // DOMPurify (de lezer) en React hebben een DOM nodig; jsdom volstaat.
    environment: 'jsdom',
    css: { include: [/app\.css/] },
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
