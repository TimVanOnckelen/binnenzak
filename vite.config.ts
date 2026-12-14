/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // The sanitizer needs a real DOM parser; jsdom provides one without a browser.
    environment: 'jsdom',
    // Vitest maakt CSS standaard leeg; app.css echt inlezen zodat tests de layoutregels voor
    // toegankelijkheid (noticeLayout.test.ts) zien. Externe domeinen bewaakt scripts/privacy-guard.mjs.
    css: { include: [/app\.css/] },
  },
})
