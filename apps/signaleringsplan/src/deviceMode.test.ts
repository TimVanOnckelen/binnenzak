import { afterEach, describe, expect, it, vi } from 'vitest'
import { LICENSE_SHARED_KEY, ORIGIN_DATABASES, type DevicePolicy, type WipeDeps } from '@binnenzak/core'
import { endSession, readBuildPolicy, readSessionEnd, wipeEverything, WIPE_DATABASES } from './deviceMode'
import { PASSKEY_OFF_FLAG } from './storage'

/*
 * #188, acceptatiecriterium 3 (B-01, ADR-0007): de gebruiker kan de modus niet uitzetten, en de
 * modus kan niet verlaagd worden via localStorage of de URL. De policy komt alleen uit de build
 * (config.json) en uit de vlag die de licentie in dit tabblad zette; geen van beide is een URL of
 * localStorage.
 */

const GEDEELD_BUILD = { deviceMode: 'shared', idleTimeoutMinutes: 10 }

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

function vulMetRommel() {
  // Alles wat iemand zou kunnen proberen om de modus omlaag te halen.
  localStorage.setItem('deviceMode', 'personal')
  localStorage.setItem('binnenzak_deviceMode', 'personal')
  localStorage.setItem('binnenzak_gebruik', 'gratis')
  localStorage.setItem('binnenzak_opslag', 'toestel')
  localStorage.setItem('signaleringsplan_deviceMode', 'personal')
  sessionStorage.setItem('deviceMode', 'personal')
}

describe('de modus kan niet omlaag', () => {
  it('een build met shared blijft shared met rommel in localStorage, ook zonder de vlag in sessionStorage', () => {
    vulMetRommel()
    expect(sessionStorage.getItem(LICENSE_SHARED_KEY)).toBeNull()
    const policy = readBuildPolicy(GEDEELD_BUILD)
    expect(policy.mode).toBe('shared')
    expect(policy.idleTimeoutMs).toBe(10 * 60_000)
  })

  it('?deviceMode=personal en ?sessie=… veranderen niets aan de policy', () => {
    for (const search of ['?deviceMode=personal', '?mode=personal&deviceMode=personal', '?sessie=beeindigd', '?sessie=personal']) {
      window.history.replaceState(null, '', `/signaleringsplan/${search}`)
      expect(readBuildPolicy(GEDEELD_BUILD).mode).toBe('shared')
      // Zonder config ook niet omhoog of omlaag via de URL: alleen de build en de vlag tellen.
      expect(readBuildPolicy(null, false).mode).toBe('personal')
    }
  })

  it('de vlag van de licentie maakt een build zonder config shared, en rommel haalt dat niet weg', () => {
    vulMetRommel()
    sessionStorage.setItem(LICENSE_SHARED_KEY, '1')
    window.history.replaceState(null, '', '/signaleringsplan/?deviceMode=personal')
    expect(readBuildPolicy(null).mode).toBe('shared')
  })

  it('een ongeldige of gemanipuleerde build-config is shared (fail closed)', () => {
    expect(readBuildPolicy({ deviceMode: 'personal', extra: 1 }, false).mode).toBe('shared')
    expect(readBuildPolicy({ deviceMode: 'Personal' }, false).mode).toBe('shared')
    expect(readBuildPolicy('personal', false).mode).toBe('shared')
  })
})

describe('readSessionEnd', () => {
  const shared: DevicePolicy = { mode: 'shared', idleTimeoutMs: 15 * 60_000, source: 'organisatie-config' }
  const personal: DevicePolicy = { mode: 'personal', idleTimeoutMs: 15 * 60_000, source: 'default' }

  it('leest de reden alleen in shared', () => {
    expect(readSessionEnd(shared, '?sessie=beeindigd')).toBe('afgemeld')
    expect(readSessionEnd(shared, '?sessie=tabblad')).toBe('tabblad')
    expect(readSessionEnd(shared, '?sessie=gedeeld')).toBe('gedeeld')
    expect(readSessionEnd(shared, '?sessie=iets')).toBeNull()
    expect(readSessionEnd(shared, '')).toBeNull()
  })

  it('in personal doet de parameter niets', () => {
    expect(readSessionEnd(personal, '?sessie=beeindigd')).toBeNull()
    expect(readSessionEnd(personal, '?sessie=tabblad')).toBeNull()
  })
})

describe('endSession', () => {
  it('wist met de databases van alle apps en met de gegeven reden', async () => {
    const end = vi.fn(async () => ({ ok: true, failed: [] }))
    await endSession('tabblad', { end })
    expect(end).toHaveBeenCalledWith({ knownDatabases: WIPE_DATABASES, reason: 'tabblad' })
    expect(WIPE_DATABASES).toEqual(ORIGIN_DATABASES)
    await endSession('afgemeld', { end, announce: false })
    expect(end).toHaveBeenLastCalledWith({ knownDatabases: WIPE_DATABASES, reason: 'afgemeld', announce: false })
  })
})

describe('wipeEverything (Alles wissen op dit toestel, personal)', () => {
  const keyring = () => ({ forgetPasskeysAfterWipe: vi.fn(async () => {}) })

  it('wist alles van de origin, ook sessionStorage, en herlaadt', async () => {
    localStorage.setItem('signaleringsplan_backup_since', '1')
    sessionStorage.setItem(LICENSE_SHARED_KEY, '1')
    let deps: WipeDeps | undefined
    const wipe = vi.fn(async (d: WipeDeps) => {
      deps = d
      d.localStorage?.().clear()
      d.sessionStorage?.().clear()
      return { ok: true, failed: [] }
    })
    const navigate = vi.fn()
    const k = keyring()
    const result = await wipeEverything({ keyring: k, passkeys: [], wipe, navigate })
    expect(result.ok).toBe(true)
    expect(deps?.knownDatabases).toEqual([...ORIGIN_DATABASES])
    expect(deps?.sessionStorage).toBeDefined()
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(k.forgetPasskeysAfterWipe).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('./')
  })

  it('met een passkey: na het wissen de passkeys vergeten en de vlag zetten, zodat de app het na herladen zegt', async () => {
    const wipe = vi.fn(async (d: WipeDeps) => {
      d.sessionStorage?.().clear()
      return { ok: true, failed: [] }
    })
    const k = keyring()
    await wipeEverything({ keyring: k, passkeys: ['cred-1'], wipe, navigate: vi.fn() })
    expect(k.forgetPasskeysAfterWipe).toHaveBeenCalledWith(['cred-1'])
    expect(sessionStorage.getItem(PASSKEY_OFF_FLAG)).toBe('1')
  })

  it('onleesbare passkeys (null): toch de vlag, liever te veel waarschuwen', async () => {
    const k = keyring()
    await wipeEverything({ keyring: k, passkeys: null, wipe: async () => ({ ok: true, failed: [] }), navigate: vi.fn() })
    expect(k.forgetPasskeysAfterWipe).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(PASSKEY_OFF_FLAG)).toBe('1')
  })

  it('mislukt het wissen, dan geen herlaadbeurt: de app meldt het', async () => {
    const navigate = vi.fn()
    const result = await wipeEverything({ keyring: keyring(), passkeys: [], wipe: async () => ({ ok: false, failed: ['indexeddb'] }), navigate })
    expect(result.ok).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })
})
