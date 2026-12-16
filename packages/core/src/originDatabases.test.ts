import { describe, expect, it } from 'vitest'
import { RECENT_DATABASE } from './recent'
import { keyDatabaseName } from './crypto/keystore'
import { ORIGIN_DATABASES, STORAGE_APP_IDS, appDocumentDatabase, appOwnDatabases, isStorageApp } from './originDatabases'

// Reviewbevinding #172 (ADR-0007, B-58): wissen zonder `indexedDB.databases()` moet de databases
// van elke app op de origin raken, niet alleen die van de app die het wissen start.
describe('ORIGIN_DATABASES', () => {
  it('bevat het document en de sleutels van elke app met opslag, en de recente lijst', () => {
    for (const app of STORAGE_APP_IDS) {
      expect(ORIGIN_DATABASES).toContain(`binnenzak-${app}`)
      expect(ORIGIN_DATABASES).toContain(keyDatabaseName(app))
    }
    expect(ORIGIN_DATABASES).toContain(RECENT_DATABASE)
  })

  it('kent Gezinsplan en het Signaleringsplan letterlijk', () => {
    expect(ORIGIN_DATABASES).toEqual(
      expect.arrayContaining([
        'binnenzak-gezinsplan',
        'binnenzak-gezinsplan-sleutels',
        'binnenzak-signaleringsplan',
        'binnenzak-signaleringsplan-sleutels',
        'binnenzak-recent',
      ]),
    )
  })

  it('heeft geen dubbels en kan niet gewijzigd worden tijdens het draaien', () => {
    expect(new Set(ORIGIN_DATABASES).size).toBe(ORIGIN_DATABASES.length)
    expect(Object.isFrozen(ORIGIN_DATABASES)).toBe(true)
    expect(Object.isFrozen(STORAGE_APP_IDS)).toBe(true)
  })

  it('heeft alleen geldige app-ID\'s', () => {
    for (const app of STORAGE_APP_IDS) expect(app).toMatch(/^[a-z][a-z0-9-]{0,31}$/)
  })
})

describe('appOwnDatabases en isStorageApp', () => {
  it('geeft het document en de sleutels van één app', () => {
    expect(appDocumentDatabase('gezinsplan')).toBe('binnenzak-gezinsplan')
    expect(appOwnDatabases('gezinsplan')).toEqual(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels'])
  })

  it('herkent alleen geregistreerde apps', () => {
    expect(isStorageApp('gezinsplan')).toBe(true)
    expect(isStorageApp('signaleringsplan')).toBe(true)
    expect(isStorageApp('onbekend')).toBe(false)
    expect(isStorageApp('toString')).toBe(false)
  })
})
