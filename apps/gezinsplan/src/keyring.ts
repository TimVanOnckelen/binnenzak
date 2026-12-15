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
  createKeySource,
  createKeyStore,
  disablePasskey,
  enablePasskey,
  evaluatePrf,
  isCryptoError,
  passkeyEnabled,
  prfSupport,
  registerPasskey,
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
 * "Opnieuw beginnen" zonder passkey: de records zijn zonder de passkey niet te openen. Wist de
 * records en de sleutel; de volgende start maakt een nieuwe sleutel.
 */
export async function forgetEverything(k: Keyring): Promise<void> {
  // clear() wist sinds de review ook de sleutel (en de DEK in het geheugen), zoals bij
  // "Gegevens van dit toestel wissen".
  await k.store.clear()
}
