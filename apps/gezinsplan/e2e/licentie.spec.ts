import { expect, test, type Page } from '@playwright/test'
import { openApp } from './app'

/*
 * #31: de licentiestates, met een mock van de licentie-API. Alleen fictieve gegevens.
 *
 * Wat deze build kan: zolang aanmelden niet bestaat, is Gezinsplan altijd `gratis` (B-10,
 * src/license.ts). Niets in de app zet `organisatie`, dus de states actief, gratie en alleen-lezen
 * zijn in de productiebuild niet te bereiken. Wat hier getest wordt, is de belofte die wel geldt:
 * wat de licentie-API ook zou antwoorden en welke token er ook in de cache staat, de app roept de
 * API niet aan, toont geen licentiemelding en laat bewerken toe. Zo vangen we in WebKit een
 * regressie waarbij een kapotte of verlopen token de gratis versie op slot zet.
 *
 * Waarom de organisatie-states hier (nog) niet staan: daarvoor moet de build een token van een
 * test-sleutel aanvaarden of een testingang krijgen die de licentiestate zet. Dat raakt de
 * tokenverificatie (ADR-0005) en hoort niet in een testissue zonder spec van de architect.
 *
 * Waarom de mock elk verzoek ook afbreekt na het noteren: er mag nooit een echt verzoek naar
 * api.binnenzak.be vertrekken vanuit een test, en zeker niet met inhoud (ADR-0001).
 */

const API = 'https://api.binnenzak.be'
/** Fictieve token in de vorm van een JWS: drie segmenten, geen geldige handtekening. */
const NEP_TOKEN = 'eyJhbGciOiJFUzI1NiIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJmaWN0aWVmIiwiZXhwIjoxfQ.AAAA'

type Antwoord = { status: number; body?: string } | 'netwerkfout'
const STATES: Record<string, Antwoord> = {
  'actief (200 met token)': { status: 200, body: JSON.stringify({ token: NEP_TOKEN }) },
  'verlopen (200 met verlopen token)': { status: 200, body: JSON.stringify({ token: NEP_TOKEN.replace('.AAAA', '.BBBB') }) },
  'ongeldig (200 zonder JSON-token)': { status: 200, body: '{"iets":"anders"}' },
  'geweigerd (403)': { status: 403 },
  'serverfout (500)': { status: 500 },
  'geen verbinding': 'netwerkfout',
}

const LICENTIEMELDINGEN = [/Alleen lezen/, /licentie kon niet vernieuwd/i, /nieuwe versie\. Herlaad/i, /niet in de licentie/i]

/** Zet de mock-API en blokkeert elk ander extern verzoek; geeft de genoteerde verzoeken terug. */
async function mockApi(page: Page, antwoord: Antwoord) {
  const naarApi: string[] = []
  const buiten: string[] = []
  await page.route('**', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue()
    if (url.origin === API) {
      // Alleen methode en pad noteren: nooit headers of body (die zouden een SSO-token kunnen bevatten).
      naarApi.push(`${route.request().method()} ${url.pathname}`)
      if (antwoord === 'netwerkfout') return route.abort('internetdisconnected')
      return route.fulfill({ status: antwoord.status, contentType: 'application/json', body: antwoord.body ?? '' })
    }
    buiten.push(url.host)
    return route.abort()
  })
  return { naarApi, buiten }
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
})

for (const [naam, antwoord] of Object.entries(STATES)) {
  test(`licentie-API ${naam}: gratis versie, geen verzoek, geen melding, bewerken werkt`, async ({ page }) => {
    const { naarApi, buiten } = await mockApi(page, antwoord)
    // Een token uit een vroegere sessie in de cache: die mag de gratis versie niet beïnvloeden.
    await page.addInitScript((token) => {
      if (!sessionStorage.getItem('e2e-geseed')) {
        localStorage.setItem('binnenzak_license_token', token)
        sessionStorage.setItem('e2e-geseed', '1')
      }
    }, NEP_TOKEN)

    await openApp(page)
    const veld = page.locator('#member-name')
    await expect(veld).toBeEditable()
    await veld.fill('Testkind')
    await expect(veld).toHaveValue('Testkind')
    // Eerst de autosave afwachten, anders herlaadt een traag toestel voor het plan bewaard is.
    await expect(page.locator('.storage-badge')).toContainText('bewaard om')
    for (const melding of LICENTIEMELDINGEN) await expect(page.getByText(melding)).toHaveCount(0)

    // Ook na herladen (de start van een licentiesessie zou hier de cache lezen en vernieuwen).
    await page.reload()
    await expect(page.locator('#member-name')).toHaveValue('Testkind')
    await expect(page.locator('#member-name')).toBeEditable()
    for (const melding of LICENTIEMELDINGEN) await expect(page.getByText(melding)).toHaveCount(0)

    expect(naarApi).toEqual([])
    expect(buiten).toEqual([])
  })
}
