/*
 * De versleutelde opslag van een app en haar sleutels (#12, spec versleuteling.md §3; #172
 * verhuisd uit Gezinsplan, keyring.ts).
 *
 * Waarom in connectors en niet in core: de sleutelring stelt een LocalStore samen
 * (createEncryptedStore boven createIndexedDbConnector), en connectors hangt al af van core.
 * Geen eigen cryptografie: alles loopt via de functies van @binnenzak/core (WebCrypto, ADR-0012).
 *
 * Eén per tabblad: de app houdt de singleton bij. Twee sleutelringen in één tabblad zouden twee
 * DEK's in het geheugen houden, of een race geven bij de eerste sleutel.
 * Lui: aanmaken opent niets (geen IndexedDB, geen WebAuthn). Pas het eerste gebruik opent de
 * databases. Niet in de modus `shared`: daar is er geen sleutelopslag (§7 punt 12); de app maakt
 * de sleutelring daar nooit aan.
 */
import {
  CryptoError,
  browserWebAuthn,
  createKeySource,
  createKeyStore,
  createRecentStore,
  disablePasskey,
  enablePasskey,
  evaluatePrf,
  forgetPasskeyCredentials,
  isCryptoError,
  markFlag,
  passkeyCredentialIds,
  passkeyEnabled,
  prfSupport,
  registerPasskey,
  safeErrorName,
  unlockWithPasskey,
  type KeySource,
  type Registration,
  type WebAuthnEnv,
} from '@binnenzak/core'
import { createEncryptedStore, type EncryptedLocalStore } from './encrypted'
import { createIndexedDbConnector } from './indexeddb'

/** Een vaste bewerking, nooit inhoud of een id (ADR-0001). */
export type AppKeyringLogOp = 'recent-wissen'

export interface AppKeyringOptions {
  /**
   * De app-ID (^[a-z][a-z0-9-]{0,31}$). Bepaalt de databasenamen, de AAD van de records, de
   * HKDF-info van de passkey en de naam van de passkey (passkeyUserName).
   */
  app: string
  /** Alleen een vaste bewerking en een foutnaam uit de allowlist (`safeErrorName`). */
  log?: (op: AppKeyringLogOp, errorName: string) => void
  /** Injecteerbaar voor tests (fake-indexeddb). Standaard `globalThis.indexedDB`. */
  indexedDB?: IDBFactory | null
  /** Injecteerbaar voor tests (passkey.testkit). Standaard die van de browser. */
  webauthn?: WebAuthnEnv | null
}

export interface AppKeyring {
  readonly app: string
  store: EncryptedLocalStore
  source: KeySource
  webauthn: WebAuthnEnv | null
  /**
   * Moet het ontgrendelscherm eerst? Alleen `vergrendeld` telt hier; elke andere fout volgt het
   * gewone startpad van de app, dat ze als melding toont.
   */
  isLocked(): Promise<boolean>
  unlock(): Promise<void>
  passkeyIsOn(): Promise<boolean>
  /** false: dit toestel kan het zeker niet (geen knop tonen); null: onbekend, proberen mag. */
  canUsePasskey(): Promise<boolean | null>
  /**
   * Stap 2 van §3.3: registreren. Moet binnen de klik starten (gebruikersgebaar). `prf` ontbreekt
   * als PRF pas bij een tweede bevestiging komt; dan roept de UI `confirmPasskey` aan.
   */
  registerForUnlock(): Promise<Registration>
  /** De tweede bevestiging, als `create` geen PRF-uitvoer gaf (§3.4). Ook binnen een klik. */
  confirmPasskey(reg: Registration): Promise<Registration & { prf: Uint8Array<ArrayBuffer> }>
  /** Stappen 3 tot en met 6. */
  turnOnPasskey(reg: Registration & { prf: Uint8Array<ArrayBuffer> }): Promise<void>
  turnOffPasskey(): Promise<void>
  /**
   * Voor het wissen (§11 punt 13): de passkeys die met het wissen wegvallen. `null`: niet te
   * lezen; dan gaat de UI uit van "misschien een passkey". Waarom liever te veel waarschuwen:
   * blijft de melding weg terwijl er wel een passkey was, dan denkt de gebruiker dat laag 2 een
   * nieuw plan nog beschermt (ADR-0004, B-04).
   */
  passkeysBeforeWipe(): Promise<string[] | null>
  /**
   * Na een geslaagde wis: de passkeys die niets meer openen aan de browser melden, zodat ze uit
   * de sleutelhanger kunnen. Alleen lokaal (WebAuthn), geen netwerkverkeer.
   */
  forgetPasskeysAfterWipe(ids: readonly string[]): Promise<void>
  /**
   * "Opnieuw beginnen" zonder passkey: wist de records, de sleutel en de recente lijst van deze
   * app; de volgende start maakt een nieuwe sleutel, zonder passkey. `passkeyOffFlag`: de
   * sessionStorage-vlag waarmee de app na het herladen zegt dat de passkey uit staat.
   */
  forgetEverything(opts: { passkeyOffFlag: string }): Promise<void>
}

/*
 * De naam van de passkey (user.name en user.displayName in WebAuthn, §3.4, ADR-0004).
 *
 * Waarom geen vrije tekst: die naam wordt gesynchroniseerd naar de sleutelhanger of
 * wachtwoordmanager van het toestel (vaak buiten de EU, ADR-0010), en iedereen die op een gedeeld
 * toestel de lijst met passkeys opent, ziet hem. Een app die er de naam van een cliënt of het
 * e-mailadres van een begeleider in zou steken, lekt die dus. Daarom leidt het package de naam af
 * van de app-ID en laat het geen andere waarde toe. De app-ID zelf moet een korte technische ID
 * zijn: kleine letters, cijfers en koppeltekens, geen spaties of @. Het formaat "<App> op dit
 * toestel" is dat van Gezinsplan vóór #172, zodat bestaande passkeys dezelfde naam houden.
 */
const APP_ID = /^[a-z][a-z0-9-]{0,31}$/

/** "<App> op dit toestel". Gooit een TypeError bij een app-ID buiten het vaste formaat. */
export function passkeyUserName(app: string): string {
  if (typeof app !== 'string' || !APP_ID.test(app)) throw new TypeError('Ongeldige app-ID voor de passkey.')
  return `${app[0].toUpperCase()}${app.slice(1)} op dit toestel`
}

export function createAppKeyring(opts: AppKeyringOptions): AppKeyring {
  // Een eigen naam weigeren in plaats van negeren: wie hem meegeeft (JavaScript, of een cast),
  // verwacht hem in de passkey te zien en moet horen dat dat niet mag.
  if (Object.hasOwn(opts, 'passkeyUserName')) throw new TypeError('passkeyUserName is geen optie: de naam volgt uit de app-ID.')
  const { app } = opts
  // Meteen bij het aanmaken controleren, niet pas bij registreren: een fout app-ID mag ook geen
  // databases of AAD bepalen.
  const userName = passkeyUserName(app)
  const log = opts.log ?? (() => {})
  const idb = opts.indexedDB === undefined ? {} : { indexedDB: opts.indexedDB }
  const keys = createKeyStore({ app, ...idb })
  const source = createKeySource(keys)
  const store = createEncryptedStore(createIndexedDbConnector({ app, ...idb }), { app, keys: source })

  /**
   * Wist de recente lijst van deze app (`binnenzak-recent`, startscherm §4). Waarom: de
   * verwijzingen wijzen na het wissen naar documenten die niet meer bestaan. Best effort: ze
   * bevatten alleen UUID's en tijdstippen, geen inhoud (B-30). Een fout mag het wissen van het
   * document en de sleutel niet ongedaan laten lijken; het startscherm ruimt een dode verwijzing
   * later zelf op. Alleen in de persoonlijke modus: de sleutelring bestaat niet in `shared`.
   */
  async function clearRecent(): Promise<void> {
    const recent = createRecentStore({ app, mode: () => 'personal', ...idb })
    try {
      await recent.clear()
    } catch (e) {
      // Alleen een vaste bewerking en een foutnaam uit de allowlist, nooit een id (ADR-0001).
      log('recent-wissen', safeErrorName(e))
    } finally {
      recent.close()
    }
  }

  const k: AppKeyring = {
    app,
    store,
    source,
    webauthn: opts.webauthn === undefined ? browserWebAuthn() : opts.webauthn,
    async isLocked() {
      try {
        await k.store.list()
        return false
      } catch (e) {
        return isCryptoError(e) && e.code === 'vergrendeld'
      }
    },
    async unlock() {
      if (!k.webauthn) throw new CryptoError('prf-niet-beschikbaar')
      await unlockWithPasskey({ source: k.source, env: k.webauthn, app, recordsDekId: await k.store.recordsDekId() })
    },
    passkeyIsOn: () => passkeyEnabled(k.source),
    canUsePasskey: () => prfSupport(k.webauthn),
    async registerForUnlock() {
      if (!k.webauthn) throw new CryptoError('prf-niet-beschikbaar')
      return registerPasskey(k.webauthn, userName)
    },
    async confirmPasskey(reg) {
      if (reg.prf) return { ...reg, prf: reg.prf }
      if (!k.webauthn) throw new CryptoError('prf-niet-beschikbaar')
      return { ...reg, prf: await evaluatePrf(k.webauthn, reg.credentialId, reg.prfSalt) }
    },
    turnOnPasskey: (reg) => enablePasskey({ source: k.source, store: k.store, app, registration: reg }),
    turnOffPasskey: () => disablePasskey(k.source),
    async passkeysBeforeWipe() {
      try {
        return await passkeyCredentialIds(k.source)
      } catch {
        return null
      }
    },
    forgetPasskeysAfterWipe: (ids) => forgetPasskeyCredentials(k.webauthn, ids),
    async forgetEverything({ passkeyOffFlag }) {
      const ids = (await k.passkeysBeforeWipe()) ?? []
      // clear() wist ook de sleutel (en de DEK in het geheugen), zoals bij "Gegevens van dit
      // toestel wissen".
      await k.store.clear()
      // Meteen na het wissen van de sleutel: vanaf hier staat de passkey uit, ook als iets
      // hieronder nog misloopt en de gebruiker het opnieuw probeert. Waarde altijd `1`.
      markFlag(passkeyOffFlag)
      await k.forgetPasskeysAfterWipe(ids)
      await clearRecent()
    },
  }
  return k
}
