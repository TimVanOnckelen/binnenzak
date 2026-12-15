import { defineConfig, devices } from '@playwright/test'

/*
 * Browsertests van binnenzak.be (#110, spec docs/specs/website.md §12.2 en §12.3).
 *
 * Standaard: e2e/site.spec.ts tegen `vite preview` op de productiebuild, met de headers uit
 * hosting/site-security-headers.json (vite.config.ts). Zo test je de CSP zoals Bunny ze stuurt.
 *
 * Met SITE_URL (alleen in deploy-site.yml, job controle-live): e2e/live.spec.ts tegen de live
 * site, zonder lokale server (L3).
 *
 * Bewust `channel: 'chrome'`: de Chrome die al op het toestel of de runner staat. Een download
 * van Playwright-browsers komt van een CDN van Microsoft dat niet in docs/specs/leveranciers.md
 * staat (ADR-0010). Om dezelfde reden draait WebKit alleen lokaal, met PLAYWRIGHT_WEBKIT=1 (E8),
 * zoals in apps/gezinsplan/playwright.config.ts.
 */
const PORT = 4175
const siteUrl = process.env.SITE_URL
const metWebkit = process.env.PLAYWRIGHT_WEBKIT === '1'

function liveBasis(url: string): string {
  // Alleen https: de live check moet de echte, versleutelde site zien, niet een omleiding.
  const u = new URL(url)
  if (u.protocol !== 'https:' || u.pathname !== '/' || u.search || u.hash) {
    throw new Error('SITE_URL moet een https-adres zonder pad zijn, bv. https://binnenzak.be')
  }
  return u.origin
}

const gemeenschappelijk = {
  forbidOnly: !!process.env.CI,
  // Geen herkansing: een test die soms faalt, is een signaal en geen ruis.
  retries: 0,
  // Alleen tekst: geen HTML-rapport, geen traces, geen schermafdrukken als artefact.
  reporter: 'list' as const,
}

export default siteUrl
  ? defineConfig({
      ...gemeenschappelijk,
      testDir: 'e2e',
      testMatch: /live\.spec\.ts$/,
      use: { baseURL: liveBasis(siteUrl), channel: 'chrome', trace: 'off', screenshot: 'off', video: 'off' },
    })
  : defineConfig({
      ...gemeenschappelijk,
      testDir: 'e2e',
      testIgnore: /live\.spec\.ts$/,
      fullyParallel: true,
      use: { baseURL: `http://localhost:${PORT}`, channel: 'chrome', trace: 'off', screenshot: 'off', video: 'off' },
      projects: [
        { name: 'chrome' },
        // E8: alleen de tests met @webkit (E1, E4, E5), lokaal.
        ...(metWebkit ? [{ name: 'webkit', grep: /@webkit/, use: { ...devices['Desktop Safari'], channel: undefined } }] : []),
      ],
      webServer: {
        command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
    })
