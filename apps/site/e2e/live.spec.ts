import { expect, test } from '@playwright/test'
import { PAGINAS } from '../delen'
import { volgVreemdeVerzoeken } from './vreemd'

/*
 * L3 uit spec website §12.3 (#110): na elke deploy opent Chrome elke pagina op SITE_URL en
 * faalt bij één verzoek naar een andere host, of bij een CSP-fout in de console. Vangt wat de
 * build niet kan tonen: een optie van Bunny die HTML of CSS herschrijft of iets injecteert
 * (Optimizer, een script van de CDN).
 *
 * Daarnaast (#110, review): na het laden mag de browser geen cookie hebben (ADR-0014 punt 1,
 * /privacy.html belooft "geen cookies"). Een Set-Cookie van een Bunny-functie (Shield, een
 * bot-challenge) is geen verzoek van de pagina en zou L3 anders niet doen falen. L2 (--streng)
 * vangt de header; deze controle vangt wat de browser echt bewaart, ook via een omweg. Van een
 * cookie melden we alleen het aantal, nooit de naam, het domein of de waarde.
 *
 * Ook het foutpad (#110, derde review): een niet-bestaand pad toont wat Bunny op een 404 geeft.
 * L2 eist dat die body onze eigen dist/404.html is; deze test opent ze ook echt in Chrome en
 * faalt bij elk verzoek naar een andere host. Geen eis op status 200: het is een foutantwoord,
 * en de status 404 controleert L2 al.
 *
 * Draait alleen via playwright.config.ts met SITE_URL. Meldt alleen het aantal en de host van een
 * vreemd verzoek: de site heeft geen inhoud van bezoekers, maar een volledige URL hoort niet in
 * een CI-log.
 */

for (const { href } of PAGINAS) {
  test(`L3: ${href} doet alleen verzoeken naar de eigen host en zet geen cookie`, async ({ page, context, baseURL }) => {
    const vreemd = volgVreemdeVerzoeken(page, new URL(baseURL as string).host)
    const cspFouten: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error') cspFouten.push(/Content Security Policy/i.test(m.text()) ? 'CSP' : 'console')
    })
    const antwoord = await page.goto(href, { waitUntil: 'load' })
    expect(antwoord?.status()).toBe(200)
    await page.evaluate(() => document.fonts.ready)
    expect(vreemd).toEqual([])
    expect(cspFouten).toEqual([])
    // Alle cookies van de context, niet alleen die van de eigen host: ook een cookie voor een
    // ander domein (via een doorverwijzing of een subresource) is een schending.
    const cookies = await context.cookies()
    expect(cookies.length, 'aantal cookies na het laden').toBe(0)
  })
}

test('L3: het foutpad (echt 404-antwoord) doet alleen verzoeken naar de eigen host en zet geen cookie', async ({ page, context, baseURL }) => {
  const vreemd = volgVreemdeVerzoeken(page, new URL(baseURL as string).host)
  const cspFouten: string[] = []
  page.on('console', (m) => {
    // Alleen CSP-meldingen: Chrome logt bij een 404 altijd "Failed to load resource" als fout.
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) cspFouten.push('CSP')
  })
  // Elke run een ander pad: een 404 dat Bunny eerder cachete, verbergt anders een wijziging.
  const antwoord = await page.goto(`/binnenzak-controle-bestaat-niet-${crypto.randomUUID()}.html`, { waitUntil: 'load' })
  expect(antwoord, 'een antwoord op het foutpad').not.toBeNull()
  await page.evaluate(() => document.fonts.ready)
  expect(vreemd).toEqual([])
  expect(cspFouten).toEqual([])
  expect((await context.cookies()).length, 'aantal cookies na het laden').toBe(0)
})
