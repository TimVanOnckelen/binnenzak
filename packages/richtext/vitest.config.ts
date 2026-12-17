import { defineConfig } from 'vitest/config'

// De sanitizer en de editor hebben een echte DOM-parser nodig; jsdom volstaat, geen browser.
export default defineConfig({ test: { environment: 'jsdom' } })
