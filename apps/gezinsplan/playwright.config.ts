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
 * #108: Gezinsplan staat op /gezinsplan/ (Vite `base`, shell.md §1.1). Elke test navigeert relatief
 * tegenover deze basis (`page.goto('./')`), nooit naar `/`: daar staat de launcher, en een test die
 * per vergissing naar de root gaat, zou in `vite preview` van deze app een 404 krijgen.
 * De samengevoegde build (launcher + Gezinsplan + sw.js) test apps/shell/e2e (poort 4178).
 */
const BASIS = '/gezinsplan/'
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
 * WebKit (#104, B-06): alleen met PLAYWRIGHT_WEBKIT=1. `npx playwright install webkit` downloadt de
 * browser van het CDN van Playwright (Microsoft). Dat mag alleen in de CI-job e2e-webkit, als
 * gedocumenteerde uitzondering in docs/specs/leveranciers.md (B-52, #108); lokaal alleen op een
 * toestel waar WebKit al staat.
 */
const WEBKIT_SPEC = /(startscherm|huisstijl)\.spec\.ts$/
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
    baseURL: `http://localhost:${PORT}${BASIS}`,
    channel: 'chrome',
    // #108: de service worker hoort bij de samengevoegde build (apps/shell/e2e/sw.spec.ts). Hier
    // geblokkeerd, zodat page.route elk verzoek blijft zien (een worker kan verzoeken anders
    // zelf beantwoorden) en de tests niet van een cache afhangen. In deze losse build bestaat
    // /sw.js bovendien niet.
    serviceWorkers: 'block',
    acceptDownloads: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'persoonlijk', testIgnore: GEDEELD_SPEC, use: { baseURL: `http://localhost:${PORT}${BASIS}` } },
    ...(metWebkit
      ? [{ name: 'webkit', testMatch: WEBKIT_SPEC, use: { ...devices['Desktop Safari'], channel: undefined, baseURL: `http://localhost:${PORT}${BASIS}` } }]
      : []),
    { name: 'gedeeld-toestel', testMatch: GEDEELD_SPEC, use: { baseURL: `http://localhost:${PORT_GEDEELD}${BASIS}` } },
  ],
  webServer: [
    {
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}${BASIS}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npx vite build && npx vite preview --port ${PORT_GEDEELD} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT_GEDEELD}${BASIS}`,
      env: { BINNENZAK_CONFIG: 'e2e/fixtures/config.gedeeld.json', BINNENZAK_OUTDIR: OUTDIR_GEDEELD },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
