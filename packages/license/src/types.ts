/*
 * Types en fouten van @binnenzak/license (#19, spec licentietoken §3.1).
 */

export type LicenseState = 'active' | 'grace' | 'readonly'

export type DeviceModeClaim = 'personal' | 'shared'

export interface LicenseClaims {
  sub: string
  tid: string
  apps: string[]
  tier: string
  /** Een onbekende waarde in de token is hier al `shared` (fail closed, spec §2.3). */
  deviceMode: DeviceModeClaim
  features: string[]
  /** Seconden sinds 1970 (zoals in de token). */
  iat: number
  exp: number
  graceUntil: number
}

export type LicenseErrorCode =
  | 'ongeldig-formaat'
  | 'onbekende-sleutel'
  | 'ongeldige-handtekening'
  | 'ongeldige-claims'
  | 'andere-gebruiker'
  | 'netwerk'
  | 'server-weigert'
  | 'server-fout'

export type LicenseReason = 'geen-token' | 'verlopen' | 'app-niet-in-licentie'

export interface LicenseStatus {
  state: LicenseState
  /** null als er geen geldige token is. */
  claims: LicenseClaims | null
  reason?: LicenseReason
}

// Waarom vaste boodschappen per code: een fout belandt in een log of een diagnoserapport (B-16).
// Daar mag nooit de token, een claim (sub, tid, tier) of een antwoord van de server in staan.
const MESSAGES: Record<LicenseErrorCode, string> = {
  'ongeldig-formaat': 'De licentietoken heeft geen geldig formaat.',
  'onbekende-sleutel': 'De licentietoken is getekend met een sleutel die deze versie van de app niet kent.',
  'ongeldige-handtekening': 'De handtekening van de licentietoken klopt niet.',
  'ongeldige-claims': 'De licentietoken bevat ongeldige gegevens.',
  'andere-gebruiker': 'De licentietoken hoort bij een andere gebruiker of organisatie.',
  netwerk: 'De licentie kon niet opgehaald worden (geen verbinding).',
  'server-weigert': 'De licentieserver weigerde de aanvraag.',
  'server-fout': 'De licentieserver gaf een onverwacht antwoord.',
}

export class LicenseError extends Error {
  readonly code: LicenseErrorCode
  constructor(code: LicenseErrorCode) {
    super(MESSAGES[code])
    this.name = 'LicenseError'
    this.code = code
  }
}

export const isLicenseError = (e: unknown): e is LicenseError => e instanceof LicenseError

/** Het deel van localStorage dat de cache gebruikt; injecteerbaar voor tests. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}
