import { afterEach, describe, expect, it } from 'vitest'
import { SETTING_KEYS, deriveKek, recordAadForBackup, recordAadForDocument, wrapNewDek } from '@binnenzak/core'
import { ENCRYPTED_ORIGIN_KEY, IDB_DATABASES, LOCAL_STORAGE_KEYS } from './usePlanStore'
import { PASSKEY_OFF_FLAG, PASSKEY_USER_NAME, takePasskeyOffNotice } from './keyring'
import { LICENSE_SHARED_KEY, readLicenseShared } from './deviceMode'
import { CURRENT_KEY, DOCUMENT_KEY, LEGACY_KEY, MIGRATED_KEY, RECORD_NAME } from './format/storageMigration'
import { APP_ID } from './format/gezinsplan'

/*
 * #172: de namen waaronder Gezinsplan iets op het toestel bewaart, letterlijk vastgelegd.
 *
 * Waarom letterlijke strings en geen vergelijking met een andere export: de opslag en de
 * versleuteling verhuizen naar @binnenzak/core, connectors en ui. Verandert daarbij ongemerkt een
 * naam, dan vindt een bestaande gebruiker zijn plan, zijn recente lijst of zijn toestelsleutel
 * niet meer terug, of opent een passkey niets meer (ADR-0004). Een test die een export met
 * zichzelf vergelijkt, zou dat niet zien. Deze test is geschreven vóór de verhuizing en moet
 * daarna ongewijzigd groen blijven.
 */

afterEach(() => {
  sessionStorage.clear()
})

describe('IndexedDB', () => {
  it('de databases van Gezinsplan hebben hun huidige namen', () => {
    expect([...IDB_DATABASES].sort()).toEqual(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', 'binnenzak-recent'])
  })

  it('de meta-sleutels in de plan-database zijn onveranderd', () => {
    expect(CURRENT_KEY).toBe('current')
    expect(ENCRYPTED_ORIGIN_KEY).toBe('encryptedOrigin')
    expect(MIGRATED_KEY).toBe('migratedFromLocalStorage')
  })

  it('het record heet gezinsplan en de app-ID is gezinsplan', () => {
    expect(RECORD_NAME).toBe('gezinsplan')
    expect(APP_ID).toBe('gezinsplan')
  })
})

describe('localStorage', () => {
  it('de sleutels die de app schrijft en wist, zijn onveranderd', () => {
    expect([...LOCAL_STORAGE_KEYS].sort()).toEqual(
      ['binnenzak_license_token', 'gezinsplan_backup_since', 'gezinsplan_page_orientation', 'gezinsplan_page_size'].sort(),
    )
  })

  it('de oude sleutels van vóór IndexedDB (migratie) zijn onveranderd', () => {
    expect(DOCUMENT_KEY).toBe('gezinsplan_document')
    expect(LEGACY_KEY).toBe('gezinsplan_autosave')
  })

  it('de gedeelde instellingen van de launcher zijn onveranderd', () => {
    expect(SETTING_KEYS).toEqual({ thema: 'binnenzak_thema', opslag: 'binnenzak_opslag', gebruik: 'binnenzak_gebruik' })
  })
})

describe('sessionStorage', () => {
  it('de vlag "passkey uit na opnieuw beginnen" heeft haar huidige naam en werkt met die naam', () => {
    expect(PASSKEY_OFF_FLAG).toBe('binnenzak_gezinsplan_passkey_uit')
    sessionStorage.setItem('binnenzak_gezinsplan_passkey_uit', '1')
    expect(takePasskeyOffNotice()).toBe(true)
    expect(sessionStorage.getItem('binnenzak_gezinsplan_passkey_uit')).toBeNull()
  })

  it('de markering "licentie legde shared op" heeft haar huidige naam en werkt met die naam', () => {
    expect(LICENSE_SHARED_KEY).toBe('binnenzak_device_shared')
    expect(readLicenseShared(sessionStorage)).toBe(false)
    sessionStorage.setItem('binnenzak_device_shared', '1')
    expect(readLicenseShared(sessionStorage)).toBe(true)
  })
})

describe('versleuteling (ADR-0004, ADR-0012)', () => {
  it('de passkey heet nog altijd zo, zonder naam van de gebruiker', () => {
    expect(PASSKEY_USER_NAME).toBe('Gezinsplan op dit toestel')
  })

  it('de AAD van de records is onveranderd voor de app-ID van Gezinsplan', () => {
    const id = '00000000-0000-4000-8000-000000000172'
    expect(recordAadForDocument(APP_ID, id)).toBe(`binnenzak/v1/record/gezinsplan/doc/${id}`)
    expect(recordAadForBackup(APP_ID)).toBe('binnenzak/v1/record/gezinsplan/backup')
  })

  it('de HKDF-info van de passkey-KEK is binnenzak/v1/passkey-kek/gezinsplan', async () => {
    // Onafhankelijk afgeleid met WebCrypto en de letterlijke info: alleen als die gelijk is, opent
    // deze KEK wat de KEK van de app omhulde. Zo blijft een bestaande passkey bruikbaar.
    const prf = crypto.getRandomValues(new Uint8Array(32))
    const salt = crypto.getRandomValues(new Uint8Array(32))
    const { wrapped } = await wrapNewDek(await deriveKek(new Uint8Array(prf), salt, APP_ID))
    const base = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey'])
    const kek = await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('binnenzak/v1/passkey-kek/gezinsplan') },
      base,
      { name: 'AES-KW', length: 256 },
      false,
      ['unwrapKey'],
    )
    await expect(
      crypto.subtle.unwrapKey('raw', wrapped, kek, 'AES-KW', { name: 'AES-GCM', length: 256 }, false, ['encrypt']),
    ).resolves.toBeDefined()
  })
})
