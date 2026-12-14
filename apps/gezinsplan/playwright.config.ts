import { defineConfig } from '@playwright/test'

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
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
