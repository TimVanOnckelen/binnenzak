import type { Page } from '@playwright/test'

/*
 * Hulpjes voor de bestandsconnector (#11). Een echte bestandskiezer van de File System Access
 * API is niet te automatiseren, dus:
 * - `zonderFsa` haalt de API weg: Chrome volgt dan dezelfde terugval als Safari en iOS
 *   (<input type=file> en <a download>), die Playwright wel kan bedienen;
 * - `nepFsa` zet een nep-API in de plaats, met bestanden in het geheugen van de pagina.
 */

export async function zonderFsa(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>
    delete w.showOpenFilePicker
    delete w.showSaveFilePicker
  })
}

export interface NepSchijf {
  bestanden: Record<string, { tekst: string; lastModified: number }>
  bewaarkiezer: number
  openkiezer: number
  volgendeNaam: string
  teOpenen: string | null
  wijzigElders(naam: string, tekst: string): void
}

declare global {
  interface Window {
    __schijf: NepSchijf
  }
}

export async function nepFsa(page: Page) {
  await page.addInitScript(() => {
    let klok = Date.now()
    const schijf: NepSchijf = {
      bestanden: {},
      bewaarkiezer: 0,
      openkiezer: 0,
      volgendeNaam: 'Sam-gezinsplan.binnenzak',
      teOpenen: null,
      wijzigElders(naam, tekst) {
        schijf.bestanden[naam] = { tekst, lastModified: ++klok + 5000 }
      },
    }
    window.__schijf = schijf
    const handle = (naam: string) => ({
      kind: 'file',
      name: naam,
      async getFile() {
        const b = schijf.bestanden[naam]
        if (!b) throw new DOMException('weg', 'NotFoundError')
        return new File([b.tekst], naam, { lastModified: b.lastModified })
      },
      async createWritable() {
        let inhoud = ''
        return {
          async write(blob: Blob) {
            inhoud = await blob.text()
          },
          async close() {
            schijf.bestanden[naam] = { tekst: inhoud, lastModified: ++klok }
          },
        }
      },
      async queryPermission() {
        return 'granted'
      },
      async requestPermission() {
        return 'granted'
      },
    })
    const w = window as unknown as Record<string, unknown>
    w.showSaveFilePicker = async () => {
      schijf.bewaarkiezer++
      return handle(schijf.volgendeNaam)
    }
    w.showOpenFilePicker = async () => {
      schijf.openkiezer++
      if (!schijf.teOpenen) throw new DOMException('geannuleerd', 'AbortError')
      return [handle(schijf.teOpenen)]
    }
  })
}

export const schijf = (page: Page) => page.evaluate(() => window.__schijf)
