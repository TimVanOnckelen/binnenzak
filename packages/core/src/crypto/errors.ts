/*
 * Foutcodes van de versleuteling (spec docs/specs/versleuteling.md §6).
 *
 * Privacy (ADR-0001, B-16): een CryptoError draagt alleen een vaste code en een vaste boodschap.
 * Waarom zo streng: fouten komen in logs, meldingen en diagnoserapporten terecht. Een fout van
 * WebCrypto of WebAuthn kan in theorie iets over de invoer zeggen; die boodschap gooien we dus
 * nooit door, alleen een vaste code. Nooit de zin, sleutels, PRF-uitvoer, IV's, salts,
 * ciphertext of een credentialId.
 */

export type CryptoErrorCode =
  | 'verkeerde-zin'
  | 'onbekende-versleuteling'
  | 'ongeldige-versleuteling'
  | 'zin-te-kort'
  /**
   * Niet in de tabel van §6: §4.2 zet een maximum van 1024 tekens, maar noemt geen code. Een
   * eigen code, zodat de melding niet "te kort" zegt. Te bevestigen bij de security-review.
   */
  | 'zin-te-lang'
  | 'zinnen-verschillen'
  | 'prf-niet-beschikbaar'
  | 'passkey-geannuleerd'
  | 'passkey-past-niet'
  | 'sleutel-kwijt'
  | 'geen-webcrypto'
  | 'herversleutelen-mislukt'
  /**
   * Toestand `vergrendeld` van §3.3: de passkey is nodig voor de DEK. Geen fout voor de
   * gebruiker maar een intern signaal: de app toont dan het ontgrendelscherm.
   */
  | 'vergrendeld'

export const CRYPTO_ERROR_CODES: readonly CryptoErrorCode[] = [
  'verkeerde-zin',
  'onbekende-versleuteling',
  'ongeldige-versleuteling',
  'zin-te-kort',
  'zin-te-lang',
  'zinnen-verschillen',
  'prf-niet-beschikbaar',
  'passkey-geannuleerd',
  'passkey-past-niet',
  'sleutel-kwijt',
  'geen-webcrypto',
  'herversleutelen-mislukt',
  'vergrendeld',
]

/** Fout van de versleuteling. Bevat bewust alleen de code (geen inhoud, geen sleutelmateriaal). */
export class CryptoError extends Error {
  readonly code: CryptoErrorCode
  constructor(code: CryptoErrorCode) {
    super(`binnenzak-versleuteling: ${code}`)
    this.name = 'CryptoError'
    this.code = code
  }
}

export const isCryptoError = (e: unknown): e is CryptoError => e instanceof CryptoError

/**
 * `crypto.subtle` of een fout. Waarom een aparte controle: buiten een veilige context (http,
 * sommige ingebedde webviews) bestaat `crypto.subtle` niet, en dan mag de app niets lokaal
 * bewaren in plaats van stil onversleuteld (spec §6, `geen-webcrypto`).
 */
export function requireSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle || typeof globalThis.crypto.getRandomValues !== 'function') throw new CryptoError('geen-webcrypto')
  return subtle
}

/** Willekeurige bytes uit de CSPRNG van de browser. Nooit Math.random (spec §2). */
export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  requireSubtle()
  return globalThis.crypto.getRandomValues(new Uint8Array(n))
}
