import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORIGIN_DATABASES, RECENT_DATABASE } from '@binnenzak/core'
import { appDatabases, createFileConnector, passkeyUserName } from '@binnenzak/connectors'
import { expectNothingStored, fixture, watchIndexedDb } from '../../../packages/core/src/testkit'
import { APP_ID, openText } from './format/signaleringsplan'
import { WIPE_DATABASES } from './deviceMode'
import { createPlanSession } from './usePlan'

/*
 * #177, bouwplan test 6: in de modus `shared` komt er nooit een sleutelring en wordt
 * `indexedDB.open` nooit aangeroepen (ADR-0007, versleuteling.md §7 punt 12).
 */

beforeEach(() => {
  // De sleutelring is één per tabblad (module-singleton): elke test is een nieuw tabblad.
  vi.resetModules()
})

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
})

const TEXTS = { fasen: [{ naam: 'Groen', omschrijving: 'Rustig' }, { naam: 'Oranje', omschrijving: 'Spanning' }, { naam: 'Rood', omschrijving: 'Crisis' }] }

describe('storeFor en de modus', () => {
  it('shared: geheugen, geen sleutelring en geen indexedDB.open, ook niet na maken, bewaren en sluiten', async () => {
    const watched = watchIndexedDb()
    const { storeFor } = await import('./storage')
    const keyringOf = vi.fn()
    const store = storeFor('shared', keyringOf)
    expect(store.id).toBe('memory')
    const s = createPlanSession({ store, files: createFileConnector(), newPlanTexts: TEXTS })
    expect(await s.start()).toBeNull()
    s.newPlan()
    await s.close()
    expect(await s.start()).not.toBeNull()
    expect(keyringOf).not.toHaveBeenCalled()
    await expectNothingStored(watched, [localStorage, sessionStorage])
  })

  it('een onbekende modus telt als shared (fail closed)', async () => {
    const watched = watchIndexedDb()
    const { storeFor } = await import('./storage')
    const keyringOf = vi.fn()
    expect(storeFor('iets-anders' as never, keyringOf).id).toBe('memory')
    expect(keyringOf).not.toHaveBeenCalled()
    expect(watched.opened).toEqual([])
  })

  it('personal: de versleutelde opslag van de sleutelring van deze app, één per tabblad', async () => {
    const watched = watchIndexedDb()
    const { getKeyring, storeFor } = await import('./storage')
    // Aanmaken opent nog niets (lui).
    const k = getKeyring()
    expect(watched.opened).toEqual([])
    expect(getKeyring()).toBe(k)
    expect(k.app).toBe('signaleringsplan')
    expect(storeFor('personal')).toBe(k.store)
    k.store.close()
  })

  it('de passkey heet "Signaleringsplan op dit toestel": nooit een naam of e-mailadres (ADR-0004)', () => {
    expect(passkeyUserName(APP_ID)).toBe('Signaleringsplan op dit toestel')
  })
})

describe('databases en wissen', () => {
  it('appDatabases(signaleringsplan) werkt: de app staat in STORAGE_APP_IDS', async () => {
    const { IDB_DATABASES } = await import('./storage')
    expect(IDB_DATABASES).toEqual(appDatabases('signaleringsplan'))
    expect(IDB_DATABASES).toContain(RECENT_DATABASE)
  })

  it('wissen gebruikt de databases van alle apps op de origin, ook die van deze app', async () => {
    const { IDB_DATABASES } = await import('./storage')
    expect(WIPE_DATABASES).toBe(ORIGIN_DATABASES)
    for (const db of [...IDB_DATABASES, ...appDatabases('gezinsplan')]) expect(WIPE_DATABASES).toContain(db)
  })
})

describe('canLinkOpenedFile', () => {
  const geldig = fixture('signaleringsplan/geldig/volledig.binnenzak').text

  it('een gewoon document mag gekoppeld worden', async () => {
    const { canLinkOpenedFile } = await import('./storage')
    expect(canLinkOpenedFile(geldig, openText(geldig))).toBe(true)
    expect(canLinkOpenedFile(`\uFEFF${geldig}`, openText(geldig))).toBe(true)
  })

  it.each([
    ['een sjabloon', 'signaleringsplan/geldig/sjabloon.binnenzak'],
    ['alleen-lezen (nieuwere schemaVersion)', 'signaleringsplan/toekomst/schema-2.binnenzak'],
  ])('%s niet', async (_naam, pad) => {
    const { canLinkOpenedFile } = await import('./storage')
    const text = fixture(pad).text
    expect(canLinkOpenedFile(text, openText(text))).toBe(false)
  })

  it('een versleuteld bestand niet: terugschrijven zou een stille klare kopie zijn', async () => {
    const { canLinkOpenedFile } = await import('./storage')
    expect(canLinkOpenedFile(geldig, { ...openText(geldig), encrypted: true })).toBe(false)
  })
})
