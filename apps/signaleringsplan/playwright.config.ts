import { defineConfig, devices } from '@playwright/test'

/*
 * End-to-end-controle van Signaleringsplan, tegen `vite preview` op de productiebuild in
 * dist/signaleringsplan/ met de headers uit hosting/security-headers.json (#179). De volledige e2e
 * van de app volgt in #190.
 *
 * Bewust `channel: 'chrome'`: de Chrome die al op het toestel of de runner staat. Een download van
 * de browser-CDN van Microsoft is een leverancier die niet in docs/specs/leveranciers.md staat
 * (ADR-0010).
 *
 * Eigen poorten (4178 en 4179), naast Gezinsplan (4173, 4174), de site (4175) en de shell (4176, 4177).
 */
const PORT = 4178
/*
 * Tweede build in de modus "gedeeld toestel" (#188, ADR-0007), met e2e/fixtures/config.gedeeld.json,
 * zoals Gezinsplan (#13). Waarom een eigen poort en een eigen outDir: dist/signaleringsplan/ blijft de
 * build zonder config, zodat de privacy-guard, de deploy en de headercontrole er niets van merken.
 * Alleen `vite build`, zonder `tsc -b`: de eerste webServer doet de typecheck al, en twee tegelijk
 * zouden dezelfde tsbuildinfo schrijven. `--bypass-lock`: Vite weigert anders een tweede preview van
 * hetzelfde project naast die op poort 4178.
 */
const PORT_GEDEELD = 4179
const OUTDIR_GEDEELD = 'node_modules/.tmp/dist-signaleringsplan-gedeeld'
const GEDEELD_SPEC = /gedeeld-toestel\.spec\.ts$/
/*
 * WebKit (#190, B-06, B-52): alleen met PLAYWRIGHT_WEBKIT=1. In CI staat dat aan en downloadt de job
 * WebKit van het CDN van Playwright (gedocumenteerde uitzondering, alleen CI). WebKit draait de
 * gebruikersreizen en de modus gedeeld toestel; de rest (axe, maten, slepen) blijft op Chrome.
 */
const WEBKIT_SPEC = /(reizen|word-import|docx-export)\.spec\.ts$/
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
    acceptDownloads: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    // channel per project en niet in de gedeelde `use`: anders erft WebKit 'chrome' en weigert
    // Playwright te starten ('Unsupported webkit channel'); `channel: undefined` overschrijft niets.
    { name: 'persoonlijk', testIgnore: GEDEELD_SPEC, use: { channel: 'chrome', baseURL: `http://localhost:${PORT}` } },
    { name: 'gedeeld-toestel', testMatch: GEDEELD_SPEC, use: { channel: 'chrome', baseURL: `http://localhost:${PORT_GEDEELD}` } },
    ...(metWebkit
      ? [
          { name: 'webkit', testMatch: WEBKIT_SPEC, use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${PORT}` } },
          { name: 'webkit-gedeeld-toestel', testMatch: GEDEELD_SPEC, use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${PORT_GEDEELD}` } },
        ]
      : []),
  ],
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/signaleringsplan/`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npx vite build && npx vite preview --port ${PORT_GEDEELD} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT_GEDEELD}/signaleringsplan/`,
      env: { BINNENZAK_CONFIG: 'e2e/fixtures/config.gedeeld.json', BINNENZAK_OUTDIR: OUTDIR_GEDEELD },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
