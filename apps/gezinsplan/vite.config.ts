import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { laadSecurityHeaders } from '../../scripts/security-headers.mjs'
import { cspMeta } from '../../scripts/vite-csp-meta.mjs'
import { loadDeviceConfig, resolveOutDir } from '../../packages/core/node/buildDeviceConfig'

const securityHeaders = laadSecurityHeaders()
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

// Toestelmodus van de organisatie (#13, ADR-0007): config.json bij de build, zie packages/core/node/buildDeviceConfig.ts.
// Gooit bij een ongeldige config, zodat de build faalt in plaats van stil `personal` te bouwen.
const deviceConfig = loadDeviceConfig({ repoRoot, env: process.env })
if (deviceConfig.path) console.info(`Toestelmodus: ${deviceConfig.policy.mode} (uit ${deviceConfig.path})`)

// De meta-CSP (#2) staat in scripts/vite-csp-meta.mjs, gedeeld met de shell (#106, shell.md §8).

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cspMeta(securityHeaders)],
  define: {
    __BINNENZAK_DEVICE_POLICY__: deviceConfig.define,
  },
  build: {
    // De build landt in dist/ in de root van de repo: deploy, privacy-guard en de reproduceerbaarheidscheck
    // blijven zo ongewijzigd (#9). Elke app die er later bij komt, krijgt een eigen map.
    // BINNENZAK_OUTDIR alleen voor de tweede e2e-build in de modus `shared` (#13).
    outDir: resolveOutDir(repoRoot, process.env),
    emptyOutDir: true,
  },
  // `vite preview` geeft dezelfde security-headers als Bunny (hosting/security-headers.json, #2),
  // zodat de Playwright-tests de app met de echte CSP aan controleren. De dev-server bewust niet:
  // HMR van Vite heeft inline scripts en een websocket nodig, die de CSP blokkeert.
  // Cache-Control hangt af van het pad en is hier niet nodig; de smoke-check na de deploy
  // controleert die live.
  preview: {
    headers: securityHeaders.headers,
  },
  test: {
    // The sanitizer needs a real DOM parser; jsdom provides one without a browser.
    environment: 'jsdom',
    // Vitest maakt CSS standaard leeg; app.css echt inlezen zodat tests de layoutregels voor
    // toegankelijkheid (noticeLayout.test.ts, huisstijl.test.ts) zien; ui.css voor de NoticeBar. Externe domeinen bewaakt scripts/privacy-guard.mjs.
    css: { include: [/app\.css/, /packages\/ui\/src\/ui\.css/] },
    // De Playwright-tests (e2e/) draaien in een echte browser via `npm run e2e`, niet in Vitest.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
