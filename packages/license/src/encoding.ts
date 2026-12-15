/*
 * base64url (RFC 4648 §5, zonder padding) en het formaat van een kid (#19, spec licentietoken §2).
 * Formaatcode, geen cryptografie. Apart van verify.ts zodat jwks.ts het kan gebruiken zonder
 * importcyclus.
 */
import { LicenseError } from './types'

const B64URL = /^[A-Za-z0-9_-]*$/
export const KID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/

export function base64urlEncode(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Decodeert strikt: alleen het base64url-alfabet, geen padding, en alleen de canonieke vorm.
 * Waarom canoniek: zo heeft elke reeks bytes precies één tekstvorm. Dat sluit verwarring uit
 * tussen twee "verschillende" tokens met dezelfde inhoud (de handtekening dekt de tekst, niet de bytes).
 */
export function base64urlDecode(text: string): Uint8Array<ArrayBuffer> {
  if (typeof text !== 'string' || !B64URL.test(text) || text.length % 4 === 1) throw new LicenseError('ongeldig-formaat')
  let bin: string
  try {
    bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4))
  } catch {
    throw new LicenseError('ongeldig-formaat')
  }
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  if (base64urlEncode(bytes) !== text) throw new LicenseError('ongeldig-formaat')
  return bytes
}
