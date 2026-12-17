import { describe, expect, it } from 'vitest'

/**
 * Fouten van de app worden alleen gelogd via `logErrorCode` (@binnenzak/core): die logt een vaste
 * context en een code uit de allowlist, nooit de message of het Error-object (ADR-0001, B-16).
 * Zoals in Gezinsplan en core.
 */
const bronnen = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('console.error', () => {
  it('staat niet in de app zelf: alleen in de helper van @binnenzak/core', () => {
    expect(Object.keys(bronnen).length).toBeGreaterThan(8)
    const plekken = Object.entries(bronnen)
      .filter(([, tekst]) => /console\s*\.\s*error|console\s*\[/.test(tekst))
      .map(([pad]) => pad)
    expect(plekken).toEqual([])
  })
})
