import { describe, expect, it } from 'vitest'

/**
 * Fouten worden alleen gelogd via `logError` / `logErrorCode` (diagnose.ts): die loggen een code
 * en nooit de message of het Error-object (#30, #174, ADR-0001, B-16).
 */
const bronnen = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('console.error in @binnenzak/core', () => {
  it('staat alleen in de helper in diagnose.ts', () => {
    expect(Object.keys(bronnen).length).toBeGreaterThan(10)
    const plekken = Object.entries(bronnen)
      .filter(([, tekst]) => /console\s*\.\s*error|console\s*\[/.test(tekst))
      .map(([pad]) => pad)
    expect(plekken).toEqual(['./diagnose.ts'])
  })
})
