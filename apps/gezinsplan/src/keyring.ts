/*
 * De versleutelde opslag van dit tabblad en haar sleutels (#12, spec versleuteling.md §3).
 *
 * De sleutelring zelf staat sinds #172 in @binnenzak/connectors (appKeyring.ts). Hier blijft wat
 * van Gezinsplan is: de app-ID, de naam van de passkey, de vlag na "Opnieuw beginnen", en de
 * singleton.
 *
 * Eén per tabblad, pas aangemaakt bij het eerste gebruik (niet bij import: tests injecteren hun
 * eigen opslag). Waarom één: twee sleutelringen in één tabblad zouden twee DEK's in het geheugen
 * houden, of een race geven bij de eerste sleutel. Niet in de modus `shared` (#13): daar is er
 * geen IndexedDB, alleen geheugen (deviceMode.storesFor), en dus ook geen sleutelopslag (§7 punt
 * 12). App.tsx maakt de sleutelring daar nooit aan (KeyGate).
 */
import { takeFlag, type Registration } from '@binnenzak/core'
import { createAppKeyring, passkeyUserName, type AppKeyring } from '@binnenzak/connectors'
import { APP_ID } from './format/gezinsplan'

/**
 * Vaste naam van de passkey: nooit een naam of e-mailadres van de gebruiker (§3.4). Sinds de review
 * van #172 leidt @binnenzak/connectors hem af van de app-ID; hier alleen nog ter info (tests).
 */
export const PASSKEY_USER_NAME = passkeyUserName(APP_ID)

/**
 * sessionStorage-vlag: "Opnieuw beginnen" op het ontgrendelscherm zette de passkey uit (§11 punt 13).
 * Waarom een vlag: na het wissen herlaadt de pagina, en pas daarna kan de app de melding
 * `app.gewistPasskeyUit` tonen (zoals na "Gegevens van dit toestel wissen"). Waarom sessionStorage:
 * de vlag hoeft alleen die ene herlaadbeurt van dit tabblad te overleven. De waarde is altijd `1`:
 * geen inhoud, geen naam, geen id (ADR-0001). De app wist ze meteen bij het lezen.
 * Is sessionStorage geblokkeerd, dan ontbreekt alleen de melding na het herladen. De bevestiging
 * vooraf (`versleuteling.unlockStartOverConfirm`) zei het al. Zie de restrisico's in de PR van #12.
 */
export const PASSKEY_OFF_FLAG = 'binnenzak_gezinsplan_passkey_uit'

export type Keyring = AppKeyring

let keyring: Keyring | null = null

export function getKeyring(): Keyring {
  if (keyring) return keyring
  keyring = createAppKeyring({
    app: APP_ID,
    // Alleen een vaste tekst en een foutnaam uit de allowlist, nooit een id (ADR-0001).
    log: (_op, errorName) => console.warn('Recente lijst wissen mislukt:', errorName),
  })
  return keyring
}

/*
 * De vroegere functies van dit bestand, zodat App.tsx en de tests ongewijzigd blijven. Uitleg en
 * waarom: zie AppKeyring in @binnenzak/connectors.
 */
export const isLocked = (k: Keyring) => k.isLocked()
export const unlock = (k: Keyring) => k.unlock()
export const passkeyIsOn = (k: Keyring) => k.passkeyIsOn()
export const canUsePasskey = (k: Keyring) => k.canUsePasskey()
export const registerForUnlock = (k: Keyring) => k.registerForUnlock()
export const confirmPasskey = (k: Keyring, reg: Registration) => k.confirmPasskey(reg)
export const turnOnPasskey = (k: Keyring, reg: Registration & { prf: Uint8Array<ArrayBuffer> }) => k.turnOnPasskey(reg)
export const turnOffPasskey = (k: Keyring) => k.turnOffPasskey()
export const passkeysBeforeWipe = (k: Keyring) => k.passkeysBeforeWipe()
export const forgetPasskeysAfterWipe = (k: Keyring, ids: readonly string[]) => k.forgetPasskeysAfterWipe(ids)

/**
 * "Opnieuw beginnen" zonder passkey: wist de records, de sleutel en de recente lijst van deze
 * app. Dat zegt de bevestiging op het ontgrendelscherm (`versleuteling.unlockStartOverConfirm`),
 * en na het herladen de melding `app.gewistPasskeyUit` (via PASSKEY_OFF_FLAG).
 */
export const forgetEverything = (k: Keyring) => k.forgetEverything({ passkeyOffFlag: PASSKEY_OFF_FLAG })

/** Leest en wist de vlag in één keer, zodat de melding maar één keer verschijnt. */
export const takePasskeyOffNotice = (): boolean => takeFlag(PASSKEY_OFF_FLAG)
