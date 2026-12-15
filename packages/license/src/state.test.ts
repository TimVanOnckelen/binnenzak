import { describe, expect, it } from 'vitest'
import { licenseState } from './state'
import type { LicenseClaims } from './types'
import { DAY, T0 } from './testkit'

// Spec licentietoken §5.1 en §10.2: 7 dagen offline, 14 dagen gratie, daarna alleen-lezen.

const HOUR = 3600
const claims = (o: Partial<LicenseClaims> = {}): LicenseClaims => ({
  sub: 's',
  tid: 't',
  apps: ['gezinsplan'],
  tier: 'tot-25',
  deviceMode: 'personal',
  features: [],
  iat: T0,
  exp: T0 + 7 * DAY,
  graceUntil: T0 + 21 * DAY,
  ...o,
})
const at = (s: number) => ({ app: 'gezinsplan', now: () => s * 1000 })

describe('licenseState', () => {
  it('S1: 6 dagen 23 uur na iat (offline, uit de cache) is active', () => {
    expect(licenseState(claims(), at(T0 + 6 * DAY + 23 * HOUR))).toEqual({ state: 'active', claims: claims() })
  })

  it('S2: op exact exp is het grace', () => {
    expect(licenseState(claims(), at(T0 + 7 * DAY)).state).toBe('grace')
    expect(licenseState(claims(), at(T0 + 7 * DAY - 1)).state).toBe('active')
  })

  it('S3: exp + 13 dagen 23 uur is nog grace', () => {
    expect(licenseState(claims(), at(T0 + 7 * DAY + 13 * DAY + 23 * HOUR)).state).toBe('grace')
  })

  it('S3: milliseconden tellen niet: de vergelijking is in seconden', () => {
    expect(licenseState(claims(), { app: 'gezinsplan', now: () => (T0 + 21 * DAY) * 1000 - 1 }).state).toBe('grace')
  })

  it('S4: op exact graceUntil is het readonly (verlopen)', () => {
    expect(licenseState(claims(), at(T0 + 21 * DAY))).toEqual({ state: 'readonly', claims: claims(), reason: 'verlopen' })
  })

  it('S5: geen token is readonly (geen-token)', () => {
    expect(licenseState(null, at(T0))).toEqual({ state: 'readonly', claims: null, reason: 'geen-token' })
  })

  it('S6: apps zonder gezinsplan is readonly (app-niet-in-licentie), ook binnen de looptijd', () => {
    const c = claims({ apps: ['andere-app'] })
    expect(licenseState(c, at(T0 + DAY))).toEqual({ state: 'readonly', claims: c, reason: 'app-niet-in-licentie' })
    expect(licenseState(claims({ apps: [] }), at(T0 + DAY)).reason).toBe('app-niet-in-licentie')
  })

  it('S7: exp vóór iat (abonnement net afgelopen) is meteen grace', () => {
    const c = claims({ exp: T0 - HOUR, graceUntil: T0 - HOUR + 14 * DAY })
    expect(licenseState(c, at(T0)).state).toBe('grace')
  })

  it('gebruikt standaard Date.now', () => {
    expect(licenseState(claims({ exp: 0, graceUntil: 0, iat: 0 }), { app: 'gezinsplan' }).state).toBe('readonly')
  })
})
