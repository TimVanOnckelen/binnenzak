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
 * WebKit (#104, #31, B-06): alleen met PLAYWRIGHT_WEBKIT=1. WebKit is geen Chrome die al op het
 * toestel staat; `npx playwright install webkit` downloadt de browser van het CDN van Playwright
 * (Microsoft). Dat is sinds B-52 (2026-12-15) als uitzondering aanvaard voor CI en staat in
 * docs/specs/leveranciers.md (ADR-0010). CI zet PLAYWRIGHT_WEBKIT=1 en installeert WebKit; lokaal
 * draait het project alleen op een toestel waar WebKit staat.
 *
 * Projecten: Safari op desktop, en iPad en iPhone als emulatie (viewport, touch, user agent van
 * WebKit; het is geen echt iOS, dus een manuele test op een echt toestel blijft nodig).
 * Scenario's (#31): nieuw plan en bewerken (startscherm, verplaatsen), opslaan en openen (opslag,
 * IndexedDB en bestand), exporteren naar PDF, de gedeelde modus en de licentiestates met een
 * mock-API (licentie). Let op: deze build is altijd `gratis` (B-10), dus licentie.spec.ts test
 * dat geen enkel antwoord van de API of token in de cache de gratis versie raakt. De states van
 * een organisatie (actief, gratie, alleen-lezen) zijn pas te testen als aanmelden bestaat; zie
 * de toelichting in licentie.spec.ts.
 * Tests voor muis en hover slaan zichzelf over op iPad en iPhone (isMobile), en de test met
 * touch via CDP alleen buiten Chromium; touch in WebKit staat in afdruk-touch en verplaatsen.
 */
const WEBKIT_SPEC = /(startscherm|verplaatsen|afdruk-touch|opslag|pdf-export|licentie)\.spec\.ts$/
const metWebkit = process.env.PLAYWRIGHT_WEBKIT === '1'
const webkitGebruik = (device: keyof typeof devices, baseURL: string) => ({
  ...devices[device],
  channel: undefined,
  baseURL,
})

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
      ? [
          { name: 'webkit', testMatch: WEBKIT_SPEC, use: webkitGebruik('Desktop Safari', `http://localhost:${PORT}`) },
          { name: 'webkit-ipad', testMatch: WEBKIT_SPEC, use: webkitGebruik('iPad Pro 11', `http://localhost:${PORT}`) },
          { name: 'webkit-iphone', testMatch: WEBKIT_SPEC, use: webkitGebruik('iPhone 15', `http://localhost:${PORT}`) },
          { name: 'webkit-gedeeld-toestel', testMatch: GEDEELD_SPEC, use: webkitGebruik('Desktop Safari', `http://localhost:${PORT_GEDEELD}`) },
        ]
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
