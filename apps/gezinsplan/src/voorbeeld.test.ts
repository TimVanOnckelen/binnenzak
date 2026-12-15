import { describe, expect, it } from 'vitest'
import { newDocumentMeta, openText, serializePlan } from './format/gezinsplan'
import { stripHtml } from './model'
import { voorbeeldPlan } from './voorbeeld'
import type { LifeAspect } from './types'
import nlBE from './i18n/nl-BE.json'

// #104: het voorbeeldplan is een geldig, volledig verzonnen plan uit de build.

const all = (aspects: LifeAspect[]): LifeAspect[] => aspects.flatMap((a) => [a, ...all(a.subAspects ?? [])])

describe('voorbeeldPlan', () => {
  it('is geldig volgens het formaat en laadt zonder fouten, zonder verwijderde afbeeldingen', () => {
    const text = serializePlan(voorbeeldPlan(), newDocumentMeta())
    const opened = openText(text)
    expect(opened.readOnly).toBe(false)
    expect(opened.removedImages).toBe(0)
    expect(opened.plan.aspects).toHaveLength(4)
  })

  it('heeft meerdere takken met doelen en acties, en subtakken', () => {
    const plan = voorbeeldPlan()
    expect(plan.aspects.length).toBeGreaterThanOrEqual(3)
    expect(plan.aspects.filter((a) => (a.subAspects ?? []).length > 0).length).toBeGreaterThanOrEqual(2)
    for (const a of all(plan.aspects)) {
      const tekst = stripHtml(a.details.map((d) => d.content).join(' '))
      expect(tekst, a.title).toContain('Doel:')
      expect(tekst, a.title).toContain('Acties:')
    }
  })

  it('bevat geen links, afbeeldingen of externe verwijzingen', () => {
    const text = serializePlan(voorbeeldPlan(), newDocumentMeta())
    expect(text).not.toMatch(/https?:|<img|src=/i)
  })

  it('draagt geen voorbeeldmarkering in het bestand (die leeft alleen in het geheugen)', () => {
    const text = serializePlan(voorbeeldPlan(), newDocumentMeta())
    expect(text.toLowerCase()).not.toContain('voorbeeld')
  })

  it('geeft bij elke aanroep nieuwe id\'s', () => {
    expect(voorbeeldPlan().id).not.toBe(voorbeeldPlan().id)
  })

  it('haalt alle teksten uit nl-BE.json', () => {
    const teksten = Object.entries(nlBE).filter(([k]) => k.startsWith('voorbeeld.') && k !== 'voorbeeld.melding').map(([, v]) => v)
    const inPlan = stripHtml(JSON.stringify(voorbeeldPlan()))
    for (const v of teksten) expect(inPlan).toContain(v)
  })
})
