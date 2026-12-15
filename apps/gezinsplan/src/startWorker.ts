/*
 * De service worker van Gezinsplan starten (#108, ADR-0017, shell.md §7), pas als de modus vaststaat.
 *
 * Waarom niet meteen na het wissen bij de start, met de modus van readBuildPolicy: die kent alleen
 * de build en de markering in sessionStorage van dit tabblad. Wie /gezinsplan/ rechtstreeks opent
 * (bladwijzer, nieuw tabblad, zonder de launcher), heeft die markering niet, terwijl de gecachete
 * licentietoken `shared` kan opleggen (ADR-0007, shell.md §4.5). De escalatie in de app
 * (useLicenseSharedEscalation) komt pas later; een worker die intussen registreert, zou na het
 * wissen zijn cache opnieuw vullen (shell.md §7.4: in `shared` registreert de pagina hem niet).
 * Daarom dezelfde controle als de launcher (apps/shell/src/start.ts), vóór de registratie.
 *
 * Geen netwerk: alleen de gecachete token, lokaal geverifieerd met WebCrypto via
 * @binnenzak/license tegen de meegebouwde sleutels (ADR-0005). Niets eigens aan cryptografie.
 */
import { readLicenseShared, registreerWorker, type DevicePolicy, type WorkerContainer } from '@binnenzak/core'
import { TRUSTED_JWKS, createLicenseCache, verifyLicenseToken, type StorageLike, type TrustedJwks } from '@binnenzak/license'

export interface TokenOpties {
  /** localStorage, of null/undefined als die er niet is. Wordt alleen gelezen. */
  storage: Pick<StorageLike, 'getItem'> | null | undefined
  /** Alleen voor tests; standaard de meegebouwde sleutels. */
  jwks?: TrustedJwks
  now?: () => number
}

/**
 * Legt een geldig ondertekende gecachete token `deviceMode: shared` op?
 *
 * Waarom alleen lezen: de licentiesessie van de app bezit de cache (en het wissen van een kapotte
 * token, licentietoken.md §8). Twee schrijvers kunnen elkaars token wissen.
 * Waarom de handtekening telt en niet de ruwe claims: localStorage is onbetrouwbaar; een vervalste
 * token mag hier niets beslissen. Ze kan wel alleen maar de worker tegenhouden (de veilige kant),
 * maar zo blijft de regel dezelfde als in de launcher.
 * Waarom ook een verlopen token telt, en waarom `gebruik` niet meespeelt: verlopen gaat over de
 * licentie, niet over wat er op het toestel mag blijven. De organisatie zei `shared`, en een worker
 * overslaan is de strengere kant: hoogstens werkt de app dan niet offline.
 */
export async function tokenLegtSharedOp({ storage, jwks = TRUSTED_JWKS, now = Date.now }: TokenOpties): Promise<boolean> {
  if (!storage) return false
  const alleenLezen: StorageLike = {
    getItem: (k) => storage.getItem(k),
    setItem: () => {},
    removeItem: () => {},
  }
  let token: string | null = null
  try {
    token = createLicenseCache(alleenLezen).read()
  } catch {
    return false
  }
  if (token === null) return false
  try {
    const claims = await verifyLicenseToken(token, { jwks, now })
    return claims.deviceMode === 'shared'
  } catch {
    // Bewust geen log: een token of claim mag nooit in een log belanden (ADR-0001).
    return false
  }
}

export interface StartWorkerOpties extends Omit<TokenOpties, 'storage'> {
  policy: DevicePolicy
  serviceWorker: WorkerContainer | undefined
  localStorage: Pick<StorageLike, 'getItem'> | null | undefined
  sessionStorage: Pick<Storage, 'getItem'> | undefined
}

/** Registreert de worker alleen als dit tabblad `personal` is en blijft. Gooit nooit. */
export async function startWorker({ policy, serviceWorker, localStorage, sessionStorage, jwks, now }: StartWorkerOpties): Promise<boolean> {
  // In `shared` niets lezen en niets registreren.
  if (policy.mode !== 'personal' || !serviceWorker) return false
  if (await tokenLegtSharedOp({ storage: localStorage, jwks, now })) return false
  // Intussen kan een ander tabblad (of de app zelf) dit tabblad `shared` gemaakt hebben: de
  // markering in sessionStorage wordt vóór het wissen gezet (escalateToShared). Ook na register()
  // nog eens kijken; registreerWorker heft de registratie dan meteen op.
  const nogPersonal = () => !readLicenseShared(sessionStorage)
  if (!nogPersonal()) return false
  return registreerWorker({ mode: policy.mode, serviceWorker, magNog: nogPersonal })
}
