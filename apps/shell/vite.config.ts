import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { laadSecurityHeaders } from '../../scripts/security-headers.mjs'
import { cspMeta } from '../../scripts/vite-csp-meta.mjs'
import { loadDeviceConfig, resolveOutDir } from '../../packages/core/node/buildDeviceConfig'

const securityHeaders = laadSecurityHeaders()
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const shellDist = fileURLToPath(new URL('./dist', import.meta.url))

// Dezelfde toestelconfig als Gezinsplan (#13, ADR-0007), gelezen bij de build. Een ongeldige config
// laat de build falen in plaats van stil `personal` te bouwen.
const deviceConfig = loadDeviceConfig({ repoRoot, env: process.env })
if (deviceConfig.path) console.info(`Toestelmodus: ${deviceConfig.policy.mode} (uit ${deviceConfig.path})`)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cspMeta(securityHeaders)],
  // Geen client-side routes en geen SPA-fallback (shell.md §1.1): een onbekend pad geeft een 404,
  // ook in `vite preview`, zodat de e2e-tests de echte hosting volgen.
  appType: 'mpa',
  define: {
    __BINNENZAK_DEVICE_POLICY__: deviceConfig.define,
  },
  build: {
    // Waarom apps/shell/dist en niet dist/: Gezinsplan staat tot #108 nog op `/` en bouwt naar
    // dist/ met emptyOutDir. De samengevoegde deploy (shell op `/`, Gezinsplan op `/gezinsplan/`)
    // hoort bij #108; tot dan raakt de shell de deploy en de reproduceerbaarheid van Gezinsplan niet.
    // BINNENZAK_OUTDIR alleen voor de tweede e2e-build in de modus `shared`.
    outDir: resolveOutDir(repoRoot, process.env, process.cwd(), shellDist),
    emptyOutDir: true,
    // Geen polyfill voor modulepreload: die roept `fetch` aan, en de shell bevat bewust geen
    // netwerkcode (#106). Elke browser die binnenzak ondersteunt, kent modulepreload zelf.
    modulePreload: { polyfill: false },
  },
  // Dezelfde security-headers als Bunny (hosting/security-headers.json), zoals bij Gezinsplan.
  preview: {
    headers: securityHeaders.headers,
  },
  test: {
    environment: 'jsdom',
    css: { include: [/app\.css/] },
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
