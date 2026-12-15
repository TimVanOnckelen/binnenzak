// @binnenzak/license: licentietoken ophalen, lokaal verifiëren en de state bepalen (#19,
// spec docs/specs/licentietoken.md, ADR-0005). De testkit wordt bewust niet geëxporteerd.
export * from './types'
export { LICENSE_ISSUER, MAX_TOKEN_LENGTH, verifyLicenseToken, type VerifyOptions } from './verify'
// Formaatcode die de licentie-API (#18) hergebruikt, zodat er maar één base64url-implementatie is.
export { KID_PATTERN, base64urlDecode, base64urlEncode } from './encoding'
export { licenseState, isAtLeastAsPermissive, type StateOptions } from './state'
export { JwksError, TRUSTED_JWKS, parseJwks, type JwksErrorCode, type PublicJwk, type TrustedJwks } from './jwks'
export { LICENSE_TOKEN_KEY, createLicenseCache, type LicenseCache } from './cache'
export {
  FETCH_TIMEOUT_MS,
  LICENSE_API_BASE,
  LICENSE_TOKEN_PATH,
  MAX_RESPONSE_BYTES,
  fetchLicenseToken,
  type FetchLicenseOptions,
} from './fetch'
export { createLicenseSession, type LicenseSession, type LicenseSessionOptions, type LicenseSnapshot } from './session'
