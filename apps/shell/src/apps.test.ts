import { describe, expect, it } from 'vitest'
// Alleen in de test: de shell zelf importeert de connectors niet en opent de database nooit.
import { databaseName } from '@binnenzak/connectors'
import { ORIGIN_DATABASES, RECENT_DATABASE, keyDatabaseName } from '@binnenzak/core'
import { APPS, KNOWN_DATABASES } from './apps'
import nlBE from './i18n/nl-BE.json'

// #106, shell.md §5.1: een vaste registry, meegebouwd en nooit opgehaald.
describe('registry van de apps', () => {
  it('heeft geldige, unieke ID\'s en canonieke paden met een slash op het einde', () => {
    const ids = APPS.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const app of APPS) {
      expect(app.id).toMatch(/^[a-z0-9-]{1,32}$/)
      expect(app.pad).toMatch(/^\/[a-z0-9-]+\/$/)
      expect(app.pad).toBe(`/${app.id}/`)
      expect(Object.keys(nlBE)).toContain(app.naamKey)
      expect(['voering', 'app-mint', 'app-paars', 'app-amber']).toContain(app.kleur)
    }
  })

  it('heeft minstens één beschikbare app en één "binnenkort"', () => {
    expect(APPS.some((a) => a.beschikbaar)).toBe(true)
    expect(APPS.some((a) => !a.beschikbaar)).toBe(true)
  })

  it('kent de databases van Gezinsplan zoals de app ze noemt', () => {
    const gezinsplan = APPS.find((a) => a.id === 'gezinsplan')!
    expect(gezinsplan.beschikbaar).toBe(true)
    expect(gezinsplan.pad).toBe('/gezinsplan/')
    expect([...gezinsplan.databases]).toEqual([databaseName('gezinsplan'), keyDatabaseName('gezinsplan')])
  })

  it('"Alles wissen" kent elke database van elke app en de recente lijst', () => {
    for (const app of APPS) for (const db of app.databases) expect(KNOWN_DATABASES).toContain(db)
    expect(KNOWN_DATABASES).toContain(RECENT_DATABASE)
  })

  it('kan niet gewijzigd worden tijdens het draaien', () => {
    expect(Object.isFrozen(APPS)).toBe(true)
    expect(Object.isFrozen(KNOWN_DATABASES)).toBe(true)
  })

  // Reviewbevinding #172 (ADR-0007): de shell en de apps wissen met één lijst, niet met een kopie.
  it('"Alles wissen" gebruikt de gedeelde lijst van core, met de databases van elke app', () => {
    expect(KNOWN_DATABASES).toBe(ORIGIN_DATABASES)
    expect(KNOWN_DATABASES).toEqual(expect.arrayContaining(['binnenzak-signaleringsplan', 'binnenzak-signaleringsplan-sleutels']))
  })
})
