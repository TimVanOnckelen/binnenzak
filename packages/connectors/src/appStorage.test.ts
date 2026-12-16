import { describe, expect, it } from 'vitest'
import { ORIGIN_DATABASES } from '@binnenzak/core'
import { appDatabases } from './appStorage'

// #172: de databases van een app, letterlijk. Gezinsplan legt zijn eigen namen ook vast in
// apps/gezinsplan/src/opslagNamen.test.ts.
describe('appDatabases', () => {
  it('geeft het document, de sleutels en de gedeelde recente lijst', () => {
    expect(appDatabases('gezinsplan')).toEqual(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', 'binnenzak-recent'])
    expect(appDatabases('signaleringsplan')).toEqual(['binnenzak-signaleringsplan', 'binnenzak-signaleringsplan-sleutels', 'binnenzak-recent'])
  })

  it('geeft elke keer een nieuwe lijst', () => {
    const a = appDatabases('gezinsplan')
    a.length = 0
    expect(appDatabases('gezinsplan')).toHaveLength(3)
  })
})

// Reviewbevinding #172 (ADR-0007, B-58): het wissen kent de databases van elke app.
describe('wissen over alle apps', () => {
  it('ORIGIN_DATABASES bevat de databases van elke app die appDatabases kent', () => {
    for (const app of ['gezinsplan', 'signaleringsplan']) for (const db of appDatabases(app)) expect(ORIGIN_DATABASES).toContain(db)
  })

  it('weigert een app die niet in de registry staat', () => {
    expect(() => appDatabases('onbekende-app')).toThrow(TypeError)
    expect(() => appDatabases('')).toThrow(TypeError)
  })
})
