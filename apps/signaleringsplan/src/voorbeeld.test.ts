import { describe, expect, it } from 'vitest'
import { omitKeys, newEnvelope } from '@binnenzak/core'
import { APP_ID, CURRENT_SCHEMA_VERSION, openText, serializePlan } from './format/signaleringsplan'
import { examplePlan } from './voorbeeld'

/*
 * #178, acceptatiecriterium 6: het voorbeeldplan is duidelijk fictief en bevat geen e-mailadres en
 * geen (echt) telefoonnummer.
 */

const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []

describe('voorbeeldplan', () => {
  it('is een geldig plan: bewaren en weer openen geeft hetzelfde plan', () => {
    const plan = examplePlan()
    const at = '2026-12-18T09:00:00.000Z'
    const env = newEnvelope({ app: APP_ID, schemaVersion: CURRENT_SCHEMA_VERSION, id: globalThis.crypto.randomUUID(), createdAt: at, updatedAt: at, payload: null })
    const meta = { envelope: omitKeys(env, ['formatVersion', 'app', 'schemaVersion', 'payload']), readOnly: false }
    const text = serializePlan(plan, meta)
    expect(openText(text).plan).toEqual(plan)
  })

  it('is duidelijk fictief: de voornaam is "Voorbeeld", zonder achternaam, foto of data', () => {
    const { kop } = examplePlan()
    expect(kop.voornaam).toContain('Voorbeeld')
    expect(kop.achternaam ?? '').toBe('')
    expect(kop.foto ?? null).toBeNull()
    expect(kop.opgesteldOp ?? null).toBeNull()
    expect(kop.opgesteldDoor ?? '').toBe('')
  })

  it('bevat geen e-mailadres, geen mailto en geen telefoonnummer', () => {
    const plan = examplePlan()
    const alles = strings(plan)
    const tekst = alles.join('\n')
    expect(tekst).not.toContain('@')
    expect(tekst).not.toMatch(/mailto:/i)
    expect(tekst).not.toMatch(/tel:/i)
    for (const c of plan.contacten) {
      expect(c.telefoon ?? '').toBe('')
      expect(c.naam ?? '').toBe('')
      expect(c.rol).not.toBe('')
      expect(c.wanneer).not.toBe('')
    }
    // Geen reeks van 6 of meer cijfers, ook niet met spaties, punten of streepjes ertussen (de UUID's
    // uitgezonderd: die zijn geen tekst).
    const zonderIds = strings({ ...plan, kop: { ...plan.kop, id: '' }, fasen: plan.fasen.map((f) => ({ ...f, id: '' })), contacten: [] })
    for (const s of [...zonderIds, ...plan.contacten.flatMap((c) => [c.rol, c.wanneer ?? ''])]) {
      if (/^[0-9a-f-]{36}$/.test(s)) continue
      expect(s.replace(/[\s./()-]/g, '')).not.toMatch(/\d{6,}/)
    }
  })

  it('heeft groen, oranje en rood met items, en elke oproep nieuwe ID\'s', () => {
    const a = examplePlan()
    const b = examplePlan()
    expect(a.fasen.map((f) => f.toon)).toEqual(['groen', 'oranje', 'rood'])
    for (const f of a.fasen) expect(f.signalen.length).toBeGreaterThan(0)
    expect(a.kop.id).not.toBe(b.kop.id)
  })
})
