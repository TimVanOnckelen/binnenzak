import { defineConfig } from 'vitest/config'

// De lezer saneert item.html met DOMPurify (@binnenzak/richtext), en die heeft een DOM nodig.
// jsdom volstaat, geen browser. #177 vervangt dit door de testinstellingen in vite.config.ts.
export default defineConfig({ test: { environment: 'jsdom' } })
