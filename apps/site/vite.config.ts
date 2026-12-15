import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
import { laadSecurityHeaders } from '../../scripts/security-headers.mjs'
import { PAGINAS, delenPlugin } from './delen'

/*
 * Publieke website binnenzak.be (#110, ADR-0014, spec docs/specs/website.md §4.4).
 * Een Vite multi-page build van handgeschreven HTML en één CSS-bestand. Geen JavaScript.
 */

const map = new URL('./', import.meta.url)
const siteHeaders = laadSecurityHeaders(fileURLToPath(new URL('../../hosting/site-security-headers.json', map)))

export default defineConfig({
  base: '/',
  plugins: [delenPlugin(map)],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Niets inlinen: een lettertype als data-URL blokkeert font-src 'self', en een afbeelding
    // als data-URL is niet na te kijken in de netwerktab (site-guard S12).
    assetsInlineLimit: 0,
    // Geen modulepreload-polyfill of -links: de site heeft geen JavaScript (site-guard S6, S7).
    modulePreload: false,
    rollupOptions: {
      input: Object.fromEntries(PAGINAS.map((p) => [p.bestand.replace(/\.html$/, ''), fileURLToPath(new URL(p.bestand, map))])),
    },
  },
  // vite preview geeft dezelfde headers als Bunny (hosting/site-security-headers.json), zodat de
  // Playwright-tests de pagina's met de echte CSP controleren (spec §12.2).
  preview: {
    headers: siteHeaders.headers,
  },
  test: {
    environment: 'node',
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
  },
})
