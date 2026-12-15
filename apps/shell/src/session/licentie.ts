/*
 * De licentie zoals de shell ze ziet (#107 deel 3, shell.md §4 en §5.2). ALLEEN LEZEN.
 *
 * Waarom alleen lezen en geen netwerk: aanmelden en het ophalen van een token komen pas met #21
 * (deel 2). Tot dan bezit Gezinsplan de licentiesessie (en dus het wissen van een kapotte token,
 * licentietoken.md §8). Zouden de shell en de app allebei schrijven, dan kunnen twee tabbladen
 * elkaars token overschrijven of wissen.
 *
 * Waarom wel opnieuw verifiëren in plaats van de claims te vertrouwen: de ruwe token in
 * localStorage is onbetrouwbaar (iedereen met toegang tot het profiel of een script op de origin
 * kan ze aanpassen). Alleen een handtekening van een meegebouwde sleutel (TRUSTED_JWKS, ADR-0005)
 * telt; een vervalste token geeft dus hoogstens "geen geldige token", nooit een andere tegel.
 * De cryptografie zelf is WebCrypto via @binnenzak/license, niets eigens.
 */
import type { Gebruik } from '@binnenzak/core'
import { TRUSTED_JWKS, createLicenseCache, verifyLicenseToken, type LicenseClaims, type StorageLike, type TrustedJwks } from '@binnenzak/license'

export interface ShellLicentie {
  /** De claims van een geverifieerde token, of null (geen, kapot, vervalst of zonder `apps`). */
  claims: LicenseClaims | null
}

export const GEEN_LICENTIE: ShellLicentie = Object.freeze({ claims: null })

export interface LeesLicentieOpties {
  gebruik: Gebruik | null
  /** localStorage in `personal`; null in `shared` (daar staat de token alleen in het geheugen van de app). */
  storage: Pick<StorageLike, 'getItem'> | null
  /** Alleen voor tests; standaard de meegebouwde sleutels. */
  jwks?: TrustedJwks
  now?: () => number
}

export async function leesLicentie({ gebruik, storage, jwks = TRUSTED_JWKS, now = Date.now }: LeesLicentieOpties): Promise<ShellLicentie> {
  // Gratis (B-10) of nog geen keuze: geen licentie nodig, dus de token ook niet aanraken.
  if (gebruik !== 'organisatie' || !storage) return GEEN_LICENTIE
  // Een opslag die alleen kan lezen: zo kan de cache hier niets schrijven of wissen, ook niet bij
  // een latere wijziging in @binnenzak/license.
  const alleenLezen: StorageLike = {
    getItem: (k) => storage.getItem(k),
    setItem: () => {},
    removeItem: () => {},
  }
  const token = createLicenseCache(alleenLezen).read()
  if (token === null) return GEEN_LICENTIE
  try {
    return { claims: await verifyLicenseToken(token, { jwks, now }) }
  } catch {
    // Bewust geen log: de foutcode zegt hier niets nuttigs, en de token of een claim mag nooit
    // in een log belanden (licentietoken.md §8, ADR-0001). Een token zonder `apps` komt ook hier.
    return GEEN_LICENTIE
  }
}
