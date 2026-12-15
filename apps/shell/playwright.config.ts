import { defineConfig, devices } from '@playwright/test'

/*
 * End-to-end-tests van de shell (#106), tegen `vite preview` op de productiebuild met de headers
 * uit hosting/security-headers.json, zoals bij Gezinsplan.
 *
 * Bewust `channel: 'chrome'`: de Chrome die al op het toestel of de runner staat. Een download van
 * de browser-CDN van Microsoft is een leverancier die niet in docs/specs/leveranciers.md staat
 * (ADR-0010). WebKit (B-06) alleen met PLAYWRIGHT_WEBKIT=1, lokaal, tot een mens beslist.
 *
 * Eigen poorten (4176, 4177), zodat de e2e van Gezinsplan (4173, 4174) en de shell naast elkaar
 * kunnen draaien.
 */
const PORT = 4176
// Tweede build in de modus "gedeeld toestel" (ADR-0007), met e2e/fixtures/config.gedeeld.json.
// Eigen outDir: apps/shell/dist blijft de build zonder config (guard, reproduceerbaarheid).
// Alleen `vite build`: de eerste webServer doet de typecheck al.
const PORT_GEDEELD = 4177
const OUTDIR_GEDEELD = '../../node_modules/.tmp/dist-shell-gedeeld'
const GEDEELD_SPEC = /gedeeld\.spec\.ts$/
const metWebkit = process.env.PLAYWRIGHT_WEBKIT === '1'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Alleen tekst: geen HTML-rapport (eigen server, schermafdrukken).
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'persoonlijk', testIgnore: GEDEELD_SPEC, use: { baseURL: `http://localhost:${PORT}` } },
    ...(metWebkit
      ? [{ name: 'webkit', testIgnore: GEDEELD_SPEC, use: { ...devices['Desktop Safari'], channel: undefined, baseURL: `http://localhost:${PORT}` } }]
      : []),
    { name: 'gedeeld-toestel', testMatch: GEDEELD_SPEC, use: { baseURL: `http://localhost:${PORT_GEDEELD}` } },
  ],
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npx vite build && npx vite preview --port ${PORT_GEDEELD} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT_GEDEELD}`,
      env: { BINNENZAK_CONFIG: 'e2e/fixtures/config.gedeeld.json', BINNENZAK_OUTDIR: OUTDIR_GEDEELD },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
