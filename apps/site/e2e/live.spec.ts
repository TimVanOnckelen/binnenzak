import { expect, test } from '@playwright/test'
import { PAGINAS } from '../delen'

/*
 * L3 uit spec website §12.3 (#110): na elke deploy opent Chrome elke pagina op SITE_URL en
 * faalt bij één verzoek naar een andere host, of bij een CSP-fout in de console. Vangt wat de
 * build niet kan tonen: een optie van Bunny die HTML of CSS herschrijft of iets injecteert
 * (Optimizer, een script van de CDN).
 *
 * Draait alleen via playwright.config.ts met SITE_URL. Meldt alleen het aantal en de host van een
 * vreemd verzoek: de site heeft geen inhoud van bezoekers, maar een volledige URL hoort niet in
 * een CI-log.
 */

for (const { href } of PAGINAS) {
  test(`L3: ${href} doet alleen verzoeken naar de eigen host`, async ({ page, baseURL }) => {
    const eigen = new URL(baseURL as string).host
    const vreemd: string[] = []
    const cspFouten: string[] = []
    page.on('request', (r) => {
      const u = new URL(r.url())
      if (u.protocol === 'data:') return
      if (u.host !== eigen || u.protocol !== 'https:') vreemd.push(`${u.protocol}//${u.host}`)
    })
    page.on('console', (m) => {
      if (m.type() === 'error') cspFouten.push(/Content Security Policy/i.test(m.text()) ? 'CSP' : 'console')
    })
    const antwoord = await page.goto(href, { waitUntil: 'load' })
    expect(antwoord?.status()).toBe(200)
    await page.evaluate(() => document.fonts.ready)
    expect(vreemd).toEqual([])
    expect(cspFouten).toEqual([])
  })
}
