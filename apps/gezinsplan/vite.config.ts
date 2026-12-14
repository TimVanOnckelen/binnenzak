import { defineConfig, configDefaults } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { laadSecurityHeaders, metaCsp } from '../../scripts/security-headers.mjs'
import { loadDeviceConfig, resolveOutDir } from './buildDeviceConfig'

const securityHeaders = laadSecurityHeaders()
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

// Toestelmodus van de organisatie (#13, ADR-0007): config.json bij de build, zie buildDeviceConfig.ts.
// Gooit bij een ongeldige config, zodat de build faalt in plaats van stil `personal` te bouwen.
const deviceConfig = loadDeviceConfig({ repoRoot, env: process.env })
if (deviceConfig.path) console.info(`Toestelmodus: ${deviceConfig.policy.mode} (uit ${deviceConfig.path})`)

/**
 * Zet de CSP uit hosting/security-headers.json ook als meta-tag in de gebouwde index.html (#2).
 * Waarom: de header komt uit manuele Edge Rules bij Bunny. Ontbreekt of verschilt er een, dan
 * houdt deze tweede laag connect-src, script-src, style-src, object-src en base-uri toch aan
 * (ADR-0001, architectuur §8.1). frame-ancestors werkt niet in een meta-tag en blijft alleen
 * in de header en X-Frame-Options.
 * Alleen bij de build: de dev-server van Vite heeft inline scripts en een websocket nodig.
 * Meteen na <meta charset>: de policy moet gelden vóór het eerste script dat Vite in <head> zet.
 * metaCsp weigert ", <, > en &, dus de waarde kan het attribuut niet verlaten.
 */
function cspMeta(): Plugin {
  const content = metaCsp(securityHeaders.headers['Content-Security-Policy'] ?? '')
  const charset = /<meta charset="UTF-8" \/>/
  return {
    name: 'binnenzak-csp-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        // Liever een kapotte build dan een build zonder tweede laag.
        if (!charset.test(html)) throw new Error('cspMeta: <meta charset="UTF-8" /> niet gevonden in index.html')
        return html.replace(charset, `$&\n    <meta http-equiv="Content-Security-Policy" content="${content}" />`)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cspMeta()],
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
    // toegankelijkheid (noticeLayout.test.ts) zien. Externe domeinen bewaakt scripts/privacy-guard.mjs.
    css: { include: [/app\.css/] },
    // De Playwright-tests (e2e/) draaien in een echte browser via `npm run e2e`, niet in Vitest.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
