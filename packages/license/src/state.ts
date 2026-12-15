/*
 * Van claims naar een licentiestate (#19, spec licentietoken §5.1, B-15). Puur en synchroon.
 */
import type { LicenseClaims, LicenseState, LicenseStatus } from './types'

export interface StateOptions {
  /** De naam van de app zoals in de claim `apps`, bv. "gezinsplan". */
  app: string
  /** Klok in milliseconden; standaard Date.now. */
  now?: () => number
}

/**
 * - geen geldige token → readonly (geen-token)
 * - `apps` bevat de app niet → readonly (app-niet-in-licentie)
 * - nu < exp → active; exp ≤ nu < graceUntil → grace; anders readonly (verlopen)
 *
 * Waarom `readonly` en nooit "geblokkeerd": openen en exporteren blijven altijd mogelijk (B-15,
 * principe 5). Wat elke state mag, beslist de app.
 */
export function licenseState(claims: LicenseClaims | null, { app, now = Date.now }: StateOptions): LicenseStatus {
  if (!claims) return { state: 'readonly', claims: null, reason: 'geen-token' }
  if (!claims.apps.includes(app)) return { state: 'readonly', claims, reason: 'app-niet-in-licentie' }
  const nowSec = Math.floor(now() / 1000)
  if (nowSec < claims.exp) return { state: 'active', claims }
  if (nowSec < claims.graceUntil) return { state: 'grace', claims }
  return { state: 'readonly', claims, reason: 'verlopen' }
}

const RANK: Record<LicenseState, number> = { readonly: 0, grace: 1, active: 2 }

/** Is `next` minstens zo ruim als `current`? Voor de sessieregel (spec §5.3). */
export const isAtLeastAsPermissive = (next: LicenseState, current: LicenseState) => RANK[next] >= RANK[current]
