import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { laadSecurityHeaders } from '../../scripts/security-headers.mjs'
import { cspMeta } from '../../scripts/vite-csp-meta.mjs'
import { loadDeviceConfig, resolveOutDir } from '../../packages/core/node/buildDeviceConfig'

const securityHeaders = laadSecurityHeaders()
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
// #179: het pad op app.binnenzak.be (shell.md §1.1). deploy.yml uploadt dist/ in de root.
const appDist = resolve(repoRoot, 'dist', 'signaleringsplan')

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
  // Het pad waarop de app staat (shell.md §1.1, #179): de assets verwijzen naar /signaleringsplan/.
  base: '/signaleringsplan/',
  // Geen client-side routes en geen SPA-fallback, zoals de shell: een onbekend pad geeft een 404.
  appType: 'mpa',
  define: {
    __BINNENZAK_DEVICE_POLICY__: deviceConfig.define,
    __BINNENZAK_VERSION__: JSON.stringify(appVersion),
    __BINNENZAK_BUILD__: JSON.stringify(buildHash),
  },
  build: {
    // dist/signaleringsplan/ (#179): deploy.yml uploadt heel dist/, dus de app gaat mee online zodra
    // deze build op main staat en de poort BUNNY_LIVEGANG_KLAAR open is. Dat is een beslissing van de
    // PO, geen technische (zie de PR).
    // emptyOutDir maakt alleen deze submap leeg, nooit dist/ zelf. Omgekeerd maakt Gezinsplan tot #108
    // heel dist/ leeg; `npm run build` bouwt de workspaces alfabetisch (gezinsplan vóór
    // signaleringsplan), dus de map overleeft een volledige build. Een aparte build van Gezinsplan
    // wist ze wel: daarom eisen privacy-guard --dist en headers:build:signaleringsplan dat
    // dist/signaleringsplan/ bestaat, zodat een gewiste build nooit stil groen wordt.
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
    // mammoth kiest in de browser een eigen bestandsleesroute (`browser`-veld in zijn package.json:
    // arrayBuffer). Vitest negeert dat veld; met dit alias test het dezelfde route als de browser.
    alias: { mammoth: fileURLToPath(new URL('../../node_modules/mammoth/mammoth.browser.js', import.meta.url)) },
    // ui.css ook: anders geeft `ui.css?raw` in een test een lege tekst en controleert die niets.
    css: { include: [/(app|ui)\.css/] },
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
