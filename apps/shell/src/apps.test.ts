import { describe, expect, it } from 'vitest'
// Alleen in de test: de shell zelf importeert de connectors niet en opent de database nooit.
import { appDatabases, databaseName } from '@binnenzak/connectors'
import { ORIGIN_DATABASES, RECENT_DATABASE, STORAGE_APP_IDS, appOwnDatabases, keyDatabaseName } from '@binnenzak/core'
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

  // #186: de derde regel in de registry. Waarom de connectors-naam in de test: de connectors openen
  // de database echt; staat hier een andere naam, dan wist "Alles wissen" in een browser zonder
  // `indexedDB.databases()` het plan niet, en slaat de shell het kiesscherm niet over (B-48).
  it('kent de databases van Signaleringsplan zoals de app ze noemt', () => {
    const signaleringsplan = APPS.find((a) => a.id === 'signaleringsplan')!
    expect(signaleringsplan).toBeDefined()
    expect(signaleringsplan.beschikbaar).toBe(true)
    expect(signaleringsplan.pad).toBe('/signaleringsplan/')
    expect(signaleringsplan.naamKey).toBe('shell.app.signaleringsplan')
    expect([...signaleringsplan.databases]).toEqual([databaseName('signaleringsplan'), keyDatabaseName('signaleringsplan')])
    // Gelijk aan wat de app zelf opent (appDatabases in connectors), zonder de gedeelde recente lijst.
    expect([...signaleringsplan.databases]).toEqual(appDatabases('signaleringsplan').filter((db) => db !== RECENT_DATABASE))
    for (const db of signaleringsplan.databases) expect(KNOWN_DATABASES).toContain(db)
  })

  it('elke beschikbare app met opslag staat in de registry met haar eigen databases', () => {
    // Zo kan een volgende app in STORAGE_APP_IDS niet vergeten worden in de launcher.
    for (const id of STORAGE_APP_IDS) {
      const app = APPS.find((a) => a.id === id)
      expect(app, id).toBeDefined()
      if (app!.beschikbaar) expect([...app!.databases]).toEqual(appOwnDatabases(id))
    }
  })

  it('de tegel van Signaleringsplan is niet verwarbaar met de fasekleuren groen, oranje en rood', () => {
    // voering (koraal, ±11°) lijkt op rood, app-mint (±162°) op groen en app-amber (±37°) op oranje
    // (shell.md §5.1). Het Signaleringsplan toont zelf fasen in die kleuren; een tegel in een
    // fasekleur zou suggereren dat hij een fase aangeeft.
    const signaleringsplan = APPS.find((a) => a.id === 'signaleringsplan')!
    expect(['voering', 'app-mint', 'app-amber']).not.toContain(signaleringsplan.kleur)
    expect(signaleringsplan.kleur).toBe('app-paars')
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
