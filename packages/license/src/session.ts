/*
 * Een licentiesessie: start uit de cache, vernieuwen, en de sessieregel (#19, spec licentietoken
 * §5.3, §5.4 en §8).
 *
 * De sessieregel: zolang de app open staat, wordt de state alleen beter (readonly → grace →
 * active), nooit strenger. Waarom: ADR-0005, niemand midden in een crisisgesprek buitensluiten.
 * De strengere state geldt bij de volgende start. Ook de klok die voorbij `exp` of `graceUntil`
 * gaat, verandert een lopende sessie niet.
 */
import type { LicenseCache } from './cache'
import { TRUSTED_JWKS, type TrustedJwks } from './jwks'
import { isAtLeastAsPermissive, licenseState } from './state'
import { LicenseError, type LicenseClaims, type LicenseErrorCode, type LicenseStatus } from './types'
import { verifyLicenseToken } from './verify'

export interface LicenseSnapshot {
  status: LicenseStatus
  /** Een vernieuwing gaf een token met een sleutel die deze versie niet kent: de app herladen (§4.3). */
  updateNeeded: boolean
  /** De laatste foutcode, voor de diagnose (B-16). Nooit de token of een claim. */
  lastError: LicenseErrorCode | null
  /** De laatste vernieuwing mislukte (netwerk of server): opnieuw proberen bij `online`. */
  refreshFailed: boolean
}

export interface LicenseSessionOptions {
  app: string
  cache: LicenseCache
  /** Haalt een ruwe token op, bv. `() => fetchLicenseToken({...})`. */
  fetchToken: () => Promise<string>
  jwks?: TrustedJwks
  now?: () => number
  expected?: { sub?: string; tid?: string }
  issuer?: string
}

export interface LicenseSession {
  /** Bepaalt de state uit de gecachete token. Een ongeldige gecachete token wordt gewist. */
  start(): Promise<LicenseSnapshot>
  /** Haalt een nieuwe token op. Gooit nooit; het resultaat staat in de snapshot. */
  refresh(): Promise<LicenseSnapshot>
  snapshot(): LicenseSnapshot
  subscribe(listener: (snapshot: LicenseSnapshot) => void): () => void
}

const codeOf = (error: unknown): LicenseErrorCode => (error instanceof LicenseError ? error.code : 'server-fout')

export function createLicenseSession(options: LicenseSessionOptions): LicenseSession {
  const { app, cache, fetchToken, jwks = TRUSTED_JWKS, now = Date.now, expected, issuer } = options
  const verify = (token: string) => verifyLicenseToken(token, { jwks, now, expected, issuer })
  const stateOf = (claims: LicenseClaims | null) => licenseState(claims, { app, now })

  let snap: LicenseSnapshot = { status: stateOf(null), updateNeeded: false, lastError: null, refreshFailed: false }
  const listeners = new Set<(s: LicenseSnapshot) => void>()
  const publish = (next: LicenseSnapshot) => {
    snap = next
    for (const l of [...listeners]) l(snap)
    return snap
  }
  // Na elkaar: twee vernieuwingen tegelijk zouden in willekeurige volgorde de cache overschrijven.
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => {})
    return run
  }

  /**
   * Een token met `deviceMode: shared` mag niet op het toestel blijven (ADR-0007): wat de build
   * ook zegt, de token kan de modus alleen strenger maken.
   */
  const applyDeviceMode = (claims: LicenseClaims) => {
    if (claims.deviceMode === 'shared') cache.toMemoryOnly()
  }

  const start = () =>
    serial(async () => {
      const token = cache.read()
      let claims: LicenseClaims | null = null
      let lastError: LicenseErrorCode | null = null
      if (token !== null) {
        try {
          claims = await verify(token)
          applyDeviceMode(claims)
        } catch (error) {
          // Gemanipuleerd, kapot, van een andere gebruiker of met een sleutel die niet meer
          // vertrouwd is: weg ermee, zodat ze niet bij elke start opnieuw faalt (spec §8).
          lastError = codeOf(error)
          cache.clear()
        }
      }
      return publish({ status: stateOf(claims), updateNeeded: false, lastError, refreshFailed: false })
    })

  const refresh = () =>
    serial(async () => {
      let token: string
      try {
        token = await fetchToken()
      } catch (error) {
        // Netwerk of server: de gecachete token blijft gelden, zonder melding (spec §5.4).
        return publish({ ...snap, lastError: codeOf(error), refreshFailed: true })
      }
      let claims: LicenseClaims
      try {
        claims = await verify(token)
      } catch (error) {
        // Een token die de verificatie niet doorstaat, vervangt de cache niet. Een onbekende
        // sleutel betekent meestal: de API tekent al met een nieuwe sleutel, deze app is oud.
        const code = codeOf(error)
        return publish({ ...snap, lastError: code, updateNeeded: code === 'onbekende-sleutel', refreshFailed: false })
      }
      applyDeviceMode(claims)
      // Ook een strengere token wordt bewaard: die geldt vanaf de volgende start.
      cache.write(token)
      const next = stateOf(claims)
      const status = isAtLeastAsPermissive(next.state, snap.status.state) ? next : snap.status
      return publish({ status, updateNeeded: false, lastError: null, refreshFailed: false })
    })

  return {
    start,
    refresh,
    snapshot: () => snap,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
