/*
 * De versleutelde opslag van dit tabblad en haar sleutels (#12, spec versleuteling.md §3).
 *
 * Eén per tabblad, pas aangemaakt bij het eerste gebruik (niet bij import: tests injecteren hun
 * eigen opslag). Niet in de modus `shared` (#13): daar is er geen IndexedDB, alleen geheugen
 * (deviceMode.storesFor), en dus ook geen sleutelopslag (§7 punt 12).
 */
import {
  CryptoError,
  browserWebAuthn,
  createRecentStore,
  createKeySource,
  createKeyStore,
  disablePasskey,
  enablePasskey,
  evaluatePrf,
  forgetPasskeyCredentials,
  isCryptoError,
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
import { createEncryptedStore, createIndexedDbConnector, type EncryptedLocalStore } from '@binnenzak/connectors'
import { APP_ID } from './format/gezinsplan'

/** Vaste naam van de passkey: nooit een naam of e-mailadres van de gebruiker (§3.4). */
export const PASSKEY_USER_NAME = 'Gezinsplan op dit toestel'

export interface Keyring {
  store: EncryptedLocalStore
  source: KeySource
  webauthn: WebAuthnEnv | null
}

let keyring: Keyring | null = null

export function getKeyring(): Keyring {
  if (keyring) return keyring
  const keys = createKeyStore({ app: APP_ID })
  const source = createKeySource(keys)
  const store = createEncryptedStore(createIndexedDbConnector({ app: APP_ID }), { app: APP_ID, keys: source })
  keyring = { store, source, webauthn: browserWebAuthn() }
  return keyring
}

/**
 * Moet het ontgrendelscherm eerst? Alleen `vergrendeld` telt hier; elke andere fout volgt het
 * gewone startpad (usePlanStore), dat ze als melding toont.
 */
export async function isLocked(k: Keyring): Promise<boolean> {
  try {
    await k.store.list()
    return false
  } catch (e) {
    return isCryptoError(e) && e.code === 'vergrendeld'
  }
}

export async function unlock(k: Keyring): Promise<void> {
  if (!k.webauthn) throw new CryptoError('prf-niet-beschikbaar')
  await unlockWithPasskey({ source: k.source, env: k.webauthn, app: APP_ID, recordsDekId: await k.store.recordsDekId() })
}

export const passkeyIsOn = (k: Keyring) => passkeyEnabled(k.source)

/** false: dit toestel kan het zeker niet (geen knop tonen); null: onbekend, proberen mag. */
export const canUsePasskey = (k: Keyring) => prfSupport(k.webauthn)

/**
 * Stap 2 van §3.3: registreren. Moet binnen de klik starten (gebruikersgebaar). Geeft `null`
 * als PRF pas bij een tweede bevestiging komt; dan roept de UI `confirmPasskey` aan.
 */
export async function registerForUnlock(k: Keyring): Promise<Registration> {
  if (!k.webauthn) throw new CryptoError('prf-niet-beschikbaar')
  return registerPasskey(k.webauthn, PASSKEY_USER_NAME)
}

/** De tweede bevestiging, als `create` geen PRF-uitvoer gaf (§3.4). Ook binnen een klik. */
export async function confirmPasskey(k: Keyring, reg: Registration): Promise<Registration & { prf: Uint8Array<ArrayBuffer> }> {
  if (reg.prf) return { ...reg, prf: reg.prf }
  if (!k.webauthn) throw new CryptoError('prf-niet-beschikbaar')
  return { ...reg, prf: await evaluatePrf(k.webauthn, reg.credentialId, reg.prfSalt) }
}

/** Stappen 3 tot en met 6. */
export const turnOnPasskey = (k: Keyring, reg: Registration & { prf: Uint8Array<ArrayBuffer> }) =>
  enablePasskey({ source: k.source, store: k.store, app: APP_ID, registration: reg })

export const turnOffPasskey = (k: Keyring) => disablePasskey(k.source)

/**
 * Voor het wissen (§11 punt 13): de passkeys die met het wissen wegvallen. `null`: niet te lezen;
 * dan gaat de UI uit van "misschien een passkey". Waarom liever te veel waarschuwen: blijft de
 * melding weg terwijl er wel een passkey was, dan denkt de gebruiker dat laag 2 een nieuw plan
 * nog beschermt (ADR-0004, B-04).
 */
export async function passkeysBeforeWipe(k: Keyring): Promise<string[] | null> {
  try {
    return await passkeyCredentialIds(k.source)
  } catch {
    return null
  }
}

/**
 * Na een geslaagde wis: de passkeys die niets meer openen aan de browser melden, zodat ze uit de
 * sleutelhanger kunnen. Alleen lokaal (WebAuthn), geen netwerkverkeer.
 */
export const forgetPasskeysAfterWipe = (k: Keyring, ids: readonly string[]) => forgetPasskeyCredentials(k.webauthn, ids)

/**
 * sessionStorage-vlag: "Opnieuw beginnen" op het ontgrendelscherm zette de passkey uit (§11 punt 13).
 * Waarom een vlag: na het wissen herlaadt de pagina, en pas daarna kan de app de melding
 * `app.gewistPasskeyUit` tonen (zoals na "Gegevens van dit toestel wissen"). Waarom sessionStorage:
 * de vlag hoeft alleen die ene herlaadbeurt van dit tabblad te overleven. De waarde is altijd `1`:
 * geen inhoud, geen naam, geen id (ADR-0001). De app wist ze meteen bij het lezen.
 */
export const PASSKEY_OFF_FLAG = 'binnenzak_gezinsplan_passkey_uit'

function markPasskeyOff() {
  try {
    window.sessionStorage.setItem(PASSKEY_OFF_FLAG, '1')
  } catch {
    // Geblokkeerd: dan ontbreekt alleen de melding na het herladen. De bevestiging vooraf
    // (`versleuteling.unlockStartOverConfirm`) zei het al. Zie de restrisico's in de PR.
  }
}

/** Leest en wist de vlag in één keer, zodat de melding maar één keer verschijnt. */
export function takePasskeyOffNotice(): boolean {
  try {
    const set = window.sessionStorage.getItem(PASSKEY_OFF_FLAG) !== null
    window.sessionStorage.removeItem(PASSKEY_OFF_FLAG)
    return set
  } catch {
    return false
  }
}

/**
 * Wist de recente lijst van deze app (`binnenzak-recent`, startscherm §4). Waarom: de
 * verwijzingen wijzen na het wissen naar plannen die niet meer bestaan. Best effort: ze bevatten
 * alleen UUID's en tijdstippen, geen inhoud (B-30). Een fout mag het wissen van het plan en de
 * sleutel niet ongedaan laten lijken; het startscherm ruimt een dode verwijzing later zelf op.
 * Alleen in de persoonlijke modus: de sleutelring bestaat niet in `shared` (KeyGate).
 */
async function clearRecent(): Promise<void> {
  const recent = createRecentStore({ app: APP_ID, mode: () => 'personal' })
  try {
    await recent.clear()
  } catch (e) {
    // Alleen een vaste tekst en een foutnaam uit de allowlist, nooit een id (ADR-0001).
    console.warn('Recente lijst wissen mislukt:', safeErrorName(e))
  } finally {
    recent.close()
  }
}

/**
 * "Opnieuw beginnen" zonder passkey: de records zijn zonder de passkey niet te openen. Wist de
 * records, de sleutel en de recente lijst van deze app; de volgende start maakt een nieuwe
 * sleutel, zonder passkey. Dat zegt de bevestiging op het ontgrendelscherm
 * (`versleuteling.unlockStartOverConfirm`), en na het herladen de melding `app.gewistPasskeyUit`
 * (via PASSKEY_OFF_FLAG). De oude passkey opent daarna niets meer.
 */
export async function forgetEverything(k: Keyring): Promise<void> {
  const ids = (await passkeysBeforeWipe(k)) ?? []
  // clear() wist sinds de review ook de sleutel (en de DEK in het geheugen), zoals bij
  // "Gegevens van dit toestel wissen".
  await k.store.clear()
  // Meteen na het wissen van de sleutel: vanaf hier staat de passkey uit, ook als iets
  // hieronder nog misloopt en de gebruiker het opnieuw probeert.
  markPasskeyOff()
  await forgetPasskeysAfterWipe(k, ids)
  await clearRecent()
}
