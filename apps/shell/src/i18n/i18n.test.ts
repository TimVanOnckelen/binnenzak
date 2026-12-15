import { describe, expect, it } from 'vitest'
import nlBE from './nl-BE.json'
import { formatDate, formatTime } from './index'

// B-07: elke tekst van de shell staat in nl-BE.json.
describe('teksten van de shell', () => {
  const bronnen = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

  it('bevat elke sleutel die in de code gebruikt wordt', () => {
    const sleutels = new Set(Object.keys(nlBE))
    const ontbrekend: string[] = []
    for (const [pad, bron] of Object.entries(bronnen)) {
      if (/\.test\.tsx?$/.test(pad)) continue
      for (const m of bron.matchAll(/\bt\('([\w.]+)'/g)) if (!sleutels.has(m[1])) ontbrekend.push(m[1])
      // Sleutels die als waarde in de code staan (registry, themakeuzes).
      for (const m of bron.matchAll(/(?:naamKey|key): '([\w.]+)'/g)) if (!sleutels.has(m[1])) ontbrekend.push(m[1])
    }
    expect(ontbrekend).toEqual([])
  })

  it('heeft geen ongebruikte sleutels', () => {
    const alles = Object.entries(bronnen)
      .filter(([pad]) => !/\.test\.tsx?$/.test(pad))
      .map(([, bron]) => bron)
      .join('\n')
    const ongebruikt = Object.keys(nlBE).filter((k) => !alles.includes(`'${k}'`))
    expect(ongebruikt).toEqual([])
  })

  it('noteert datum en tijd in nl-BE', () => {
    expect(formatDate(new Date(2026, 11, 15, 14, 5))).toBe('15/12/2026')
    expect(formatTime(new Date(2026, 11, 15, 14, 5))).toBe('14:05')
  })
})
