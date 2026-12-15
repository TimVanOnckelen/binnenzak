import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { INACTIVE_AFTER_DAYS } from './admin'
import { TIERS } from './tiers'

// SL8 (bouwplan #20 §7, AC 1 "De telling klopt met de seat-simulator"): de simulator in
// docs/seats.html volgt dezelfde regels als de code. B-28: de code wint, de simulator volgt.

const html = readFileSync(fileURLToPath(new URL('../../../docs/seats.html', import.meta.url)), 'utf8')
const script = html.slice(html.lastIndexOf('<script>'))

function constant(name: string): number {
  const m = new RegExp(`\\b${name}=(\\d+)\\b`).exec(script)
  if (!m) throw new Error(`constante ${name} niet gevonden`)
  return Number(m[1])
}

describe('SL8: docs/seats.html volgt de code', () => {
  it('FREE = INACTIVE_AFTER_DAYS + 1: vrij op dag 31 (B-28)', () => {
    expect(constant('FREE')).toBe(INACTIVE_AFTER_DAYS + 1)
    expect(constant('FREE')).toBe(31)
    // De regel zelf: vrij zodra er FREE dagen voorbij zijn sinds "laatst actief".
    expect(script).toContain('S.day-p.l>=FREE')
  })

  it('de staffel van de simulator is een echte staffel uit B-29, met de grens van +25% uit de code', () => {
    const limit = constant('LIMIT')
    expect(Object.values(TIERS)).toContain(limit)
    expect(script).toMatch(/TIER='(tot-\d+)'/)
    expect(TIERS[/TIER='(tot-\d+)'/.exec(script)![1]]).toBe(limit)
    expect(script).toContain('u*4>=LIMIT*5')
    expect(script).toContain('u<=LIMIT')
  })

  it('geen buffer en geen weigering meer (B-11, ADR-0005 punt 5)', () => {
    expect(html).not.toMatch(/kan er niet nieuw bij/i)
    expect(html).not.toMatch(/\bBUF\b/)
    expect(html).not.toMatch(/buffer-stoel|\+10%/i)
    expect(html).not.toMatch(/vraag je beheerder/i)
  })

  it('geen "30 dagen" als moment waarop een stoel vrijkomt, wel dag 31 en de tijdlijn van Jens op dag 91', () => {
    expect(html).toMatch(/dag 31/i)
    expect(html).toContain('Dag 91')
    expect(html).not.toContain('Dag 90<')
  })

  it('begeleiders krijgen geen staffelmelding, alleen de beheerder (ADR-0013 alternatief C)', () => {
    expect(html).not.toMatch(/organisatie vol zit en de begeleider nieuw is/)
    expect(html).toMatch(/niemand wordt geblokkeerd/i)
  })
})
