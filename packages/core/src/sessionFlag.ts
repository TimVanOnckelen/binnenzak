/*
 * Een vlag in sessionStorage die één herlaadbeurt van dit tabblad overleeft (#172, verhuisd uit
 * Gezinsplan, keyring.ts).
 *
 * Waarom sessionStorage: zo'n vlag hoeft alleen de volgende pagina van dit tabblad te bereiken
 * (bv. de melding na "Opnieuw beginnen" op het ontgrendelscherm). localStorage zou ze laten staan
 * voor een volgende sessie, en in de modus `shared` staat daar niets.
 * Waarom de waarde altijd `1` is: de vlag draagt nooit inhoud, een naam of een id (ADR-0001).
 * Alleen haar aanwezigheid telt.
 */
import { getSessionStorage } from './storage'

type FlagStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined

/**
 * Zet de vlag. Slikt een geblokkeerde opslag in: dan ontbreekt alleen wat de vlag na het
 * herladen zou tonen. De aanroeper documenteert wat dat betekent.
 */
export function markFlag(key: string, storage: FlagStorage = getSessionStorage()): void {
  try {
    storage?.setItem(key, '1')
  } catch {
    // Geblokkeerd: geen vlag. Zie hierboven.
  }
}

/** Leest en wist de vlag in één keer, zodat wat erop volgt maar één keer gebeurt. */
export function takeFlag(key: string, storage: FlagStorage = getSessionStorage()): boolean {
  try {
    const set = storage?.getItem(key) != null
    storage?.removeItem(key)
    return set
  } catch {
    return false
  }
}
