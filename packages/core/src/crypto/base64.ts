/*
 * Base64 voor bytes in JSON (spec docs/specs/versleuteling.md §2.1).
 *
 * - Overal base64 **met padding** (RFC 4648 §4), behalve het credentialId van WebAuthn, dat
 *   base64url zonder padding is (zoals WebAuthn zelf).
 * - Waarom zo streng bij het lezen: een versleuteld bestand is onbetrouwbare invoer. We weigeren
 *   witruimte, ontbrekende of foute padding en niet-canonieke reststukken (bits die niet nul
 *   zijn in het laatste teken). Zo heeft elke bytereeks precies één geldige tekst, en kan een
 *   aanvaller de AAD (die de salt als tekst bevat) niet laten verschillen voor dezelfde bytes.
 * - Geen eigen decoder in een veiligheidspad als de browser er een levert (spec §7 punt 1):
 *   `Uint8Array.fromBase64` waar die bestaat, anders `atob`/`btoa`. Beide na dezelfde
 *   strikte vormcontrole, zodat ze zich identiek gedragen (getest).
 */

/**
 * Lineair (geen geneste herhaling): een regex als `(?:[A-Za-z0-9+/]{4})*` loopt op een payload
 * van ±10 MB vast op de stack van de regex-engine. De lengte (veelvoud van 4) en de canonieke
 * hercodering hieronder maken de controle even streng.
 */
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const BASE64URL = /^[A-Za-z0-9_-]*$/

interface NativeBase64 {
  fromBase64?: (s: string, o?: { alphabet?: string; lastChunkHandling?: string }) => Uint8Array
}
interface NativeToBase64 {
  toBase64?: (o?: { alphabet?: string; omitPadding?: boolean }) => string
}

/** Voor tests: de native API uitschakelen om de terugval te testen. */
let useNative = true
export const __setNativeBase64ForTests = (on: boolean) => {
  useNative = on
}

const nativeFrom = () => (useNative ? (Uint8Array as unknown as NativeBase64).fromBase64 : undefined)

function encodeFallback(bytes: Uint8Array): string {
  let bin = ''
  // In stukken: String.fromCharCode met een te grote lijst argumenten geeft een RangeError.
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Bytes naar base64 met padding. */
export function toBase64(bytes: Uint8Array): string {
  const native = useNative ? (bytes as unknown as NativeToBase64).toBase64 : undefined
  return native ? native.call(bytes) : encodeFallback(bytes)
}

/**
 * Base64 met padding naar bytes, of `null` als de tekst geen canonieke base64 is. Geen
 * exception: de oproeper kiest de foutcode (meestal `ongeldige-versleuteling`).
 */
export function fromBase64(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== 'string' || text.length % 4 !== 0 || !BASE64.test(text)) return null
  let bytes: Uint8Array<ArrayBuffer>
  try {
    const native = nativeFrom()
    if (native) {
      bytes = new Uint8Array(native(text, { lastChunkHandling: 'strict' }))
    } else {
      const bin = atob(text)
      bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    }
  } catch {
    return null
  }
  // Canoniek: opnieuw coderen moet dezelfde tekst geven (atob aanvaardt niet-nul restbits).
  return toBase64(bytes) === text ? bytes : null
}

/** Bytes naar base64url zonder padding (alleen voor het credentialId, zoals WebAuthn). */
export const toBase64Url = (bytes: Uint8Array): string =>
  toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Base64url zonder padding naar bytes, of `null`. */
export function fromBase64Url(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== 'string' || !BASE64URL.test(text) || text.length % 4 === 1) return null
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
  return fromBase64(padded)
}
