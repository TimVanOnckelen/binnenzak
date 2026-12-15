import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { laadSecurityHeaders } from '../../scripts/security-headers.mjs'
import { cspMeta } from '../../scripts/vite-csp-meta.mjs'
import { padHeaders } from '../../scripts/vite-pad-headers.mjs'
import { loadDeviceConfig, resolveOutDir } from '../../packages/core/node/buildDeviceConfig'

const securityHeaders = laadSecurityHeaders()
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

// Dezelfde toestelconfig als Gezinsplan (#13, ADR-0007), gelezen bij de build. Een ongeldige config
// laat de build falen in plaats van stil `personal` te bouwen.
const deviceConfig = loadDeviceConfig({ repoRoot, env: process.env })
if (deviceConfig.path) console.info(`Toestelmodus: ${deviceConfig.policy.mode} (uit ${deviceConfig.path})`)

// https://vite.dev/config/
export default defineConfig({
  // padHeaders: /sw.js krijgt in `vite preview` zijn eigen CSP, zoals bij Bunny (ADR-0017, #108).
  plugins: [react(), cspMeta(securityHeaders), padHeaders(securityHeaders)],
  // Geen client-side routes en geen SPA-fallback (shell.md §1.1): een onbekend pad geeft een 404,
  // ook in `vite preview`, zodat de e2e-tests de echte hosting volgen.
  appType: 'mpa',
  define: {
    __BINNENZAK_DEVICE_POLICY__: deviceConfig.define,
  },
  build: {
    // De launcher staat op / en bouwt naar dist/ (#108, shell.md §1.1). Gezinsplan bouwt vóór de
    // shell naar dist/gezinsplan/ (volgorde van de workspaces), dus de shell mag dist/ niet leeg
    // maken. `npm run build` in de root maakt dist/ vooraf leeg (prebuild), zodat er geen oude
    // bestanden achterblijven.
    // BINNENZAK_OUTDIR alleen voor de e2e-builds (de modus `shared`, en de shell zonder apps).
    outDir: resolveOutDir(repoRoot, process.env),
    emptyOutDir: false,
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
