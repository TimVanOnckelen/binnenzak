import { defineConfig, devices } from '@playwright/test'

/*
 * End-to-end-tests met de echte security-headers aan (#2).
 *
 * Draait tegen `vite preview` op de productiebuild, die de headers uit
 * hosting/security-headers.json meegeeft (vite.config.ts). Zo test je de CSP zoals Bunny ze
 * zal sturen, niet de dev-server.
 *
 * Bewust `channel: 'chrome'`: de Chrome die al op het toestel of de GitHub-runner staat.
 * `npx playwright install` zou browsers downloaden van een CDN van Microsoft, een extra
 * leverancier in de dev-keten die niet in docs/specs/leveranciers.md staat (ADR-0010).
 * Zet PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 bij `npm ci` om elke download uit te sluiten.
 */
const PORT = 4173
/*
 * Tweede build in de modus "gedeeld toestel" (#13, ADR-0007), met e2e/fixtures/config.gedeeld.json.
 * Waarom een eigen poort en een eigen outDir: de standaard-dist/ blijft de build zonder config,
 * zodat de privacy-guard, de deploy en de reproduceerbaarheidscheck er niets van merken.
 * Alleen `vite build`, zonder `tsc -b`: de eerste webServer doet de typecheck al, en twee
 * tegelijk zouden dezelfde tsbuildinfo schrijven.
 */
const PORT_GEDEELD = 4174
const OUTDIR_GEDEELD = '../../node_modules/.tmp/dist-gedeeld'
const GEDEELD_SPEC = /gedeeld-toestel\.spec\.ts$/
/*
 * WebKit (#104, B-06): alleen met PLAYWRIGHT_WEBKIT=1. WebKit is geen Chrome die al op het toestel
 * staat; `npx playwright install webkit` downloadt de browser van een CDN van Microsoft, en dat is
 * een leverancier die niet in docs/specs/leveranciers.md staat (ADR-0010). Een mens beslist of CI
 * die download toestaat; tot dan draait dit project alleen lokaal, op een toestel waar WebKit staat.
 */
const WEBKIT_SPEC = /(startscherm|verplaatsen|afdruk-touch)\.spec\.ts$/
const metWebkit = process.env.PLAYWRIGHT_WEBKIT === '1'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Geen herkansing: een CSP-test die soms faalt, is een signaal en geen ruis.
  retries: 0,
  // Alleen tekst in de console: de HTML-rapportage start een eigen server en zou schermafdrukken
  // van testplannen bewaren.
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    acceptDownloads: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'persoonlijk', testIgnore: GEDEELD_SPEC, use: { baseURL: `http://localhost:${PORT}` } },
    ...(metWebkit
      ? [{ name: 'webkit', testMatch: WEBKIT_SPEC, use: { ...devices['Desktop Safari'], channel: undefined, baseURL: `http://localhost:${PORT}` } }]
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
