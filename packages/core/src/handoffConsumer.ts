/*
 * Eén keer per pagina de overdracht van de launcher lezen (#106, #174, shell.md §2.3). De shell
 * zet `sessionStorage.binnenzak_open`; takeHandoff valideert app en UUID en verwijdert de sleutel.
 *
 * Waarom één keer per pagina en niet per render: StrictMode roept initializers twee keer aan, en
 * de sleutel is na de eerste lezing al weg. Waarom zo vroeg (vóór het wissen in `shared`): zo blijft
 * de waarde nooit langer staan dan nodig. In `shared` geeft takeHandoff altijd null.
 */
import type { DeviceMode } from './devicePolicy'
import { takeHandoff } from './handoff'

/** Maakt de lezer voor één app. Elke aanroep van `consume` na de eerste geeft hetzelfde resultaat. */
export function createHandoffConsumer(appId: string): (mode: DeviceMode) => string | null {
  let consumed = false
  let key: string | null = null
  return (mode) => {
    if (consumed) return key
    consumed = true
    let storage: Storage | undefined
    try {
      storage = window.sessionStorage
    } catch {
      storage = undefined
    }
    key = takeHandoff(storage, appId, mode)
    return key
  }
}
