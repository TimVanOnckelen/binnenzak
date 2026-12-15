/*
 * Overdracht van de launcher naar Gezinsplan (#106, shell.md §2.3): welk plan de app bij de start
 * moet openen. De shell zet `sessionStorage.binnenzak_open`; hier wordt dat één keer per pagina
 * gelezen en meteen verwijderd (takeHandoff in @binnenzak/core valideert app en UUID).
 *
 * Waarom één keer per pagina en niet per render: StrictMode roept initializers twee keer aan, en
 * de sleutel is na de eerste lezing al weg. Waarom zo vroeg (main.tsx, vóór het wissen in `shared`):
 * zo blijft de waarde nooit langer staan dan nodig. In `shared` geeft takeHandoff altijd null.
 */
import { takeHandoff, type DeviceMode } from '@binnenzak/core'
import { APP_ID } from './format/gezinsplan'

let consumed = false
let key: string | null = null

export function consumeHandoff(mode: DeviceMode): string | null {
  if (consumed) return key
  consumed = true
  let storage: Storage | undefined
  try {
    storage = window.sessionStorage
  } catch {
    storage = undefined
  }
  key = takeHandoff(storage, APP_ID, mode)
  return key
}
