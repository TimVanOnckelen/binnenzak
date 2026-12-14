/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    // The sanitizer needs a real DOM parser; jsdom provides one without a browser.
    environment: 'jsdom',
  },
})
