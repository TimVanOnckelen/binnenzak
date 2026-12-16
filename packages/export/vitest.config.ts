import { defineConfig } from 'vitest/config'

// pageRule en de DOM-tests van sheetToPdf hebben een DOM nodig; jsdom volstaat, geen browser.
export default defineConfig({ test: { environment: 'jsdom' } })
