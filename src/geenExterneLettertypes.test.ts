import { describe, expect, it } from 'vitest'

// Bewaakt ADR-0001: geen externe lettertypes in de broncode, zodat een geëxporteerde SVG
// geen externe requests veroorzaakt.
const bronnen = import.meta.glob(['./**/*.{ts,tsx,css}', '../index.html', '../docs/seats.html'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

describe('externe lettertypes', () => {
  it('vindt de te controleren bestanden', () => {
    expect(Object.keys(bronnen).length).toBeGreaterThan(5)
  })

  it('verwijst niet naar fonts.googleapis.com of fonts.gstatic.com', () => {
    const overtreders = Object.entries(bronnen)
      .filter(([pad]) => !pad.endsWith('geenExterneLettertypes.test.ts'))
      .filter(([, inhoud]) => /fonts\.(googleapis|gstatic)\.com/.test(inhoud))
      .map(([pad]) => pad)
    expect(overtreders).toEqual([])
  })
})
