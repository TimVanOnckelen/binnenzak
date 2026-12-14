import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { laadSecurityHeaders } from './scripts/security-headers.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // `vite preview` geeft dezelfde security-headers als Bunny (hosting/security-headers.json, #2),
  // zodat de Playwright-tests de app met de echte CSP aan controleren. De dev-server bewust niet:
  // HMR van Vite heeft inline scripts en een websocket nodig, die de CSP blokkeert.
  // Cache-Control hangt af van het pad en is hier niet nodig; de smoke-check na de deploy
  // controleert die live.
  preview: {
    headers: laadSecurityHeaders().headers,
  },
  test: {
    // The sanitizer needs a real DOM parser; jsdom provides one without a browser.
    environment: 'jsdom',
    // Vitest maakt CSS standaard leeg; app.css echt inlezen zodat tests de layoutregels voor
    // toegankelijkheid (noticeLayout.test.ts) zien. Externe domeinen bewaakt scripts/privacy-guard.mjs.
    css: { include: [/app\.css/] },
    // De Playwright-tests (e2e/) draaien in een echte browser via `npm run e2e`, niet in Vitest.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
})
