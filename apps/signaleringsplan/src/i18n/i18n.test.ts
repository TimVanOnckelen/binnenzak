import { describe, expect, it } from 'vitest'
import nlBE from './nl-BE.json'

// B-07: elke tekst van Signaleringsplan staat in nl-BE.json, en elke sleutel wordt gebruikt.
describe('teksten van Signaleringsplan', () => {
  const bronnen = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../test/**'], { query: '?raw', import: 'default', eager: true })
  const code = Object.values(bronnen).join('\n')

  it('bevat elke sleutel die in de code gebruikt wordt', () => {
    // Een meervoud bestaat als `sleutel_one` en `sleutel_other` (createI18n).
    const sleutels = new Set(Object.keys(nlBE).map((k) => k.replace(/_(one|other)$/, '')))
    const ontbrekend = [...code.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]).filter((k) => !sleutels.has(k))
    expect(ontbrekend).toEqual([])
  })

  it('heeft geen ongebruikte sleutels (meervoud via _one en _other)', () => {
    const ongebruikt = Object.keys(nlBE).filter((k) => !code.includes(`'${k.replace(/_(one|other)$/, '')}'`))
    expect(ongebruikt).toEqual([])
  })

  it('noemt nergens Gezinsplan: elke tekst is van deze app', () => {
    for (const [k, v] of Object.entries(nlBE)) expect(v, k).not.toMatch(/Gezinsplan/)
  })
})
