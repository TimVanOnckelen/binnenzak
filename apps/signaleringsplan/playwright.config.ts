import { defineConfig } from '@playwright/test'

/*
 * End-to-end-controle van de hosting van Signaleringsplan (#179), tegen `vite preview` op de
 * productiebuild in dist/signaleringsplan/ met de headers uit hosting/security-headers.json.
 * De volledige e2e van de app volgt in #190.
 *
 * Bewust `channel: 'chrome'`: de Chrome die al op het toestel of de runner staat. Een download van
 * de browser-CDN van Microsoft is een leverancier die niet in docs/specs/leveranciers.md staat
 * (ADR-0010).
 *
 * Eigen poort (4178), naast Gezinsplan (4173, 4174), de site (4175) en de shell (4176, 4177).
 */
const PORT = 4178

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
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/signaleringsplan/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
