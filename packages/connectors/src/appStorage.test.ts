import { describe, expect, it } from 'vitest'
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
