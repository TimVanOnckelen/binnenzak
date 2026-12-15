/*
 * Cache van de ruwe licentietoken (#19, spec licentietoken §3.2 en §9).
 *
 * Waarom alleen de ruwe token en nooit een afgeleide state: de token wordt bij elke start opnieuw
 * geverifieerd. Wie localStorage aanpast, kan zo hoogstens een token kapotmaken, niet een state
 * kiezen.
 * Waarom het geheugen als terugval: in de modus `shared` (ADR-0007) mag er niets op het toestel
 * blijven, en als localStorage geblokkeerd of vol is, moet de app toch werken.
 */
import type { StorageLike } from './types'
import { MAX_TOKEN_LENGTH } from './verify'

/** De sleutel in localStorage. Staat in LOCAL_STORAGE_KEYS en in de cookieverklaring van de app. */
export const LICENSE_TOKEN_KEY = 'binnenzak_license_token'

export interface LicenseCache {
  read(): string | null
  write(token: string): void
  clear(): void
  /** Wist de bewaarde token en bewaart vanaf nu alleen nog in het geheugen (token met `deviceMode: shared`). */
  toMemoryOnly(): void
}

/** `storage` = null: modus `shared`, alleen in het geheugen. Gooit nooit. */
export function createLicenseCache(storage: StorageLike | null): LicenseCache {
  let persistent = storage
  let memory: string | null = null
  const remove = () => {
    try {
      persistent?.removeItem(LICENSE_TOKEN_KEY)
    } catch {
      // Niet bereikbaar: dan staat er ook niets dat we kunnen lezen.
    }
  }
  return {
    read() {
      if (memory !== null) return memory
      let value: unknown = null
      try {
        value = persistent?.getItem(LICENSE_TOKEN_KEY) ?? null
      } catch {
        value = null
      }
      // Wat uit localStorage komt is onbetrouwbaar; de verificatie controleert de rest.
      return typeof value === 'string' && value.length > 0 && value.length <= MAX_TOKEN_LENGTH ? value : null
    },
    write(token) {
      memory = token
      try {
        persistent?.setItem(LICENSE_TOKEN_KEY, token)
      } catch {
        // Vol of geblokkeerd: de token leeft dan alleen in deze sessie.
      }
    },
    clear() {
      memory = null
      remove()
    },
    toMemoryOnly() {
      if (memory === null) memory = this.read()
      remove()
      persistent = null
    },
  }
}
