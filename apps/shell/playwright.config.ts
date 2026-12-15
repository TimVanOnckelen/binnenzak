import { defineConfig, devices } from '@playwright/test'

/*
 * End-to-end-tests van de shell (#106) en van de verhuizing van Gezinsplan naar /gezinsplan/
 * (#108), tegen `vite preview` op de productiebuild met de headers uit
 * hosting/security-headers.json (ook per pad: /sw.js, scripts/vite-pad-headers.mjs).
 *
 * Bewust `channel: 'chrome'`: de Chrome die al op het toestel of de runner staat. WebKit (B-06)
 * alleen met PLAYWRIGHT_WEBKIT=1: in CI in de job e2e-webkit, die de browser van het CDN van
 * Playwright mag downloaden (B-52, uitzondering in docs/specs/leveranciers.md); lokaal alleen op een
 * toestel waar WebKit al staat.
 *
 * Poorten: 4178 en 4177, naast die van Gezinsplan (4173, 4174). De tests van de verhuizing starten
 * zelf nog een server op een vrije poort (e2e/servers.ts).
 */

/*
 * De samengevoegde build (#108): `npm run build` in de root (prebuild maakt dist/ leeg, de
 * workspaces bouwen Gezinsplan naar dist/gezinsplan/ en de shell naar dist/, postbuild schrijft
 * dist/sw.js), daarna `vite preview` van dist/ met de config van de shell (appType mpa, headers per
 * pad). Zo testen de e2e precies wat de deploy uploadt.
 * Daarna ook de "oude build" voor V5 en S6 (e2e/verhuizing.spec.ts): dezelfde code van Gezinsplan
 * met base / in node_modules/.tmp/dist-oud, zoals Gezinsplan vóór #108 op / stond. Geen codepad in
 * productie; alleen `vite build` met andere opties.
 */
const PORT = 4178
// Gelijk aan DIST_OUD in e2e/servers.ts.
const OUTDIR_OUD = '../../node_modules/.tmp/dist-oud'
/*
 * Tweede build in de modus "gedeeld toestel" (ADR-0007), met e2e/fixtures/config.gedeeld.json.
 * Eigen outDir, alleen de shell. Alleen `vite build`, zonder `tsc -b`: de eerste webServer doet de
 * typecheck al, en twee tegelijk zouden dezelfde tsbuildinfo schrijven.
 * e2e/fixtures/sw-test.js komt erbij als /sw.js: S4 registreert die worker vooraf en bewijst dat de
 * start in `shared` hem opheft (shell.md §7.4).
 */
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
    // #108: standaard geen service worker. Een worker kan verzoeken zelf beantwoorden, en dan ziet
    // page.route (bewaakNetwerk) ze niet. De specs die de worker testen, zetten 'allow' zelf.
    serviceWorkers: 'block',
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
      command:
        `npm run build --prefix ../.. && ` +
        `(cd ../gezinsplan && npx vite build --base / --outDir ${OUTDIR_OUD} --emptyOutDir --logLevel warn) && ` +
        `npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}/gezinsplan/`,
      reuseExistingServer: !process.env.CI,
      // De volledige build van alle workspaces, plus de oude build.
      timeout: 300_000,
    },
    {
      command:
        `npx vite build && ` +
        `node -e "require('node:fs').copyFileSync('e2e/fixtures/sw-test.js', '${OUTDIR_GEDEELD}/sw.js')" && ` +
        `npx vite preview --port ${PORT_GEDEELD} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT_GEDEELD}`,
      env: { BINNENZAK_CONFIG: 'e2e/fixtures/config.gedeeld.json', BINNENZAK_OUTDIR: OUTDIR_GEDEELD },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
