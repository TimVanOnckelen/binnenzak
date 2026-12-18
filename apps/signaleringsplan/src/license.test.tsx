import { describe, expect, it } from 'vitest'
import { createLicenseCache, createLicenseSession, parseJwks, type LicenseClaims } from '@binnenzak/license'
import {
  GRATIS,
  isLicenseReadOnly,
  licenseNotice,
  licenseReadOnlyText,
  toAppLicense,
  type AppLicense,
} from './license'
import { formatDate, t } from './i18n'
import { DAY, T0, generateTestKey, jwksOf, memoryStorage, signTestToken, validClaims } from '../../../packages/license/src/testkit'

/*
 * #187: de claim `apps` met `signaleringsplan`, per licentiestate, naar het model van S1 tot S6
 * (spec licentietoken §10.2). Telkens dezelfde weg als in de app: een echte, getekende token in
 * de cache → createLicenseSession (verifyLicenseToken, licenseState) → toAppLicense, met een
 * geïnjecteerde klok. Geen netwerk: fetchToken weigert altijd, en `start` haalt niets op.
 */

const HOUR = 60 * 60

async function licentieOp(claims: Record<string, unknown> | null, nowSec: number): Promise<AppLicense> {
  const key = await generateTestKey('test-187')
  const storage = memoryStorage()
  if (claims !== null) storage.setItem('binnenzak_license_token', await signTestToken(validClaims(claims), key))
  const session = createLicenseSession({
    app: 'signaleringsplan',
    cache: createLicenseCache(storage),
    fetchToken: () => Promise.reject(new Error('geen netwerk in deze test')),
    jwks: parseJwks(jwksOf(key)),
    now: () => nowSec * 1000,
  })
  return toAppLicense(await session.start())
}

const SP = { apps: ['signaleringsplan'] }
const BUNDEL = { apps: ['gezinsplan', 'signaleringsplan'] }
const stateOf = (l: AppLicense) => (l.kind === 'organisatie' ? l.status : null)

describe('Signaleringsplan per licentiestate (#187)', () => {
  it('SP1: apps zonder signaleringsplan: readonly (app-niet-in-licentie), ook binnen de looptijd', async () => {
    const l = await licentieOp({ apps: ['gezinsplan'] }, T0 + DAY)
    expect(stateOf(l)).toMatchObject({ state: 'readonly', reason: 'app-niet-in-licentie' })
    expect(isLicenseReadOnly(l)).toBe(true)
    expect(licenseReadOnlyText(l)).toBe(t('licentie.nietInLicentie'))
    expect(licenseNotice(l)).toEqual({ id: 'licentie', tone: 'info', text: t('licentie.nietInLicentie') })
  })

  it('SP2: 6 dagen 23 uur na iat (offline, uit de cache): active, bewerken mag, geen melding', async () => {
    for (const claims of [SP, BUNDEL]) {
      const l = await licentieOp(claims, T0 + 6 * DAY + 23 * HOUR)
      expect(stateOf(l)).toMatchObject({ state: 'active' })
      expect(isLicenseReadOnly(l)).toBe(false)
      expect(licenseNotice(l)).toBeNull()
    }
  })

  it('SP3: precies op exp: grace, met een waarschuwing en de datum', async () => {
    const l = await licentieOp(SP, T0 + 7 * DAY)
    expect(stateOf(l)).toMatchObject({ state: 'grace' })
    expect(isLicenseReadOnly(l)).toBe(false)
    expect(licenseNotice(l)).toEqual({ id: 'licentie', tone: 'warning', text: t('licentie.gratie', { datum: formatDate((T0 + 21 * DAY) * 1000) }) })
  })

  it('SP4: exp + 13 dagen 23 uur: nog grace', async () => {
    const l = await licentieOp(SP, T0 + 7 * DAY + 13 * DAY + 23 * HOUR)
    expect(stateOf(l)).toMatchObject({ state: 'grace' })
    expect(isLicenseReadOnly(l)).toBe(false)
  })

  it('SP5: precies op graceUntil: readonly (verlopen), met de tekst voor geen geldige licentie', async () => {
    const l = await licentieOp(SP, T0 + 21 * DAY)
    expect(stateOf(l)).toMatchObject({ state: 'readonly', reason: 'verlopen' })
    expect(isLicenseReadOnly(l)).toBe(true)
    expect(licenseNotice(l)?.text).toBe(t('licentie.alleenLezen'))
  })

  it('SP6: zonder token (B-39): readonly (geen-token)', async () => {
    const l = await licentieOp(null, T0)
    expect(stateOf(l)).toMatchObject({ state: 'readonly', reason: 'geen-token', claims: null })
    expect(isLicenseReadOnly(l)).toBe(true)
    expect(licenseNotice(l)?.text).toBe(t('licentie.alleenLezen'))
  })

  it('SP7: exp vóór iat (abonnement net afgelopen): meteen grace', async () => {
    const l = await licentieOp({ ...SP, iat: T0, exp: T0 - DAY, graceUntil: T0 + 13 * DAY }, T0)
    expect(stateOf(l)).toMatchObject({ state: 'grace' })
  })
})

describe('licentiemelding in het Signaleringsplan (spec §7)', () => {
  const claims: LicenseClaims = {
    sub: '00000000-0000-4000-8000-000000000001',
    tid: '00000000-0000-4000-8000-0000000000aa',
    apps: ['signaleringsplan'],
    tier: 'tot-25',
    deviceMode: 'personal',
    features: [],
    iat: T0,
    exp: T0 + 7 * DAY,
    graceUntil: T0 + 21 * DAY,
  }
  const org = (status: Extract<AppLicense, { kind: 'organisatie' }>['status'], updateNeeded = false): AppLicense => ({ kind: 'organisatie', status, updateNeeded })
  const alle = [
    org({ state: 'grace', claims }),
    org({ state: 'readonly', claims, reason: 'verlopen' }),
    org({ state: 'readonly', claims: null, reason: 'geen-token' }),
    org({ state: 'readonly', claims: { ...claims, apps: ['gezinsplan'] }, reason: 'app-niet-in-licentie' }),
    org({ state: 'active', claims }, true),
  ]

  it('gratis en active: geen melding (A5, B-10)', () => {
    expect(licenseNotice(GRATIS)).toBeNull()
    expect(licenseReadOnlyText(GRATIS)).toBeNull()
    expect(isLicenseReadOnly(GRATIS)).toBe(false)
    expect(licenseNotice(org({ state: 'active', claims }))).toBeNull()
  })

  it('een nodige update gaat voor; tijdens de start geen melding', () => {
    expect(licenseNotice(org({ state: 'grace', claims }, true))).toEqual({ id: 'licentie', tone: 'info', text: t('licentie.herladen') })
    const starting: AppLicense = { kind: 'organisatie', status: { state: 'readonly', claims: null, reason: 'geen-token' }, updateNeeded: false, starting: true }
    expect(licenseNotice(starting)).toBeNull()
    expect(isLicenseReadOnly(starting)).toBe(true)
  })

  it('altijd één melding met id licentie, zonder sub, tid of tier', () => {
    for (const l of alle) {
      const n = licenseNotice(l)!
      expect(n.id).toBe('licentie')
      for (const geheim of [claims.sub, claims.tid, claims.tier]) expect(n.text).not.toContain(geheim)
    }
  })

  it('de tekst noemt het Signaleringsplan, niet Gezinsplan', () => {
    expect(t('licentie.nietInLicentie')).toBe(
      'Alleen lezen: het Signaleringsplan zit niet in de licentie van je organisatie. Je kan plannen openen, afdrukken en exporteren.',
    )
    for (const key of ['licentie.gratie', 'licentie.alleenLezen', 'licentie.nietInLicentie', 'licentie.herladen'] as const) {
      expect(t(key)).not.toContain('Gezinsplan')
    }
  })
})
