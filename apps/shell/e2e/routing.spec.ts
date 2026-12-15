import { expect, test, type Page } from '@playwright/test'
import { bewaakNetwerk, kiesGratisAlsNodig } from './shell'

/*
 * Routing na de verhuizing (#108, shell.md §1 en §9.2), tegen de samengevoegde build (dist/).
 * R1 tot R4, R5 (B-51: elk voorbeeld uit de tabel in shell.md §1.3) en C1 (§9.5).
 * Alleen fictieve gegevens; elk verzoek buiten localhost laat de test falen (bewaakNetwerk).
 */

/** Wacht tot de launcher klaar is (kiesscherm of launcher), en kiest "Gratis" als dat nodig is. */
async function launcherKlaar(page: Page) {
  await kiesGratisAlsNodig(page)
}

/** Wacht tot Gezinsplan gestart is (startscherm of werkruimte). */
async function gezinsplanKlaar(page: Page) {
  await page.locator('main.start, .workspace').first().waitFor({ state: 'attached' })
}

test('R1: / en /index.html tonen de launcher, /gezinsplan/ en /gezinsplan/index.html tonen Gezinsplan', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  for (const pad of ['/', '/index.html']) {
    await page.goto(pad)
    await expect(page, pad).toHaveTitle('binnenzak')
    await launcherKlaar(page)
  }
  for (const pad of ['/gezinsplan/', '/gezinsplan/index.html']) {
    await page.goto(pad)
    await expect(page, pad).toHaveTitle('Gezinsplan')
    await gezinsplanKlaar(page)
  }
  net.geenVerzoekenBuiten()
})

test('R2 (B-50): een onbekend pad geeft een 404, nooit de launcher of een app', async ({ request }) => {
  // Via request: Chrome breekt een navigatie naar een lege 404 af voor de test het antwoord ziet.
  for (const pad of ['/bestaat-niet', '/gezinsplan/bestaat-niet', '/gezinsplan/diep/pad', '/bestaat-niet?sessie=beeindigd']) {
    const res = await request.get(pad)
    expect(res.status(), pad).toBe(404)
    expect(await res.text(), pad).not.toContain('<div id="root">')
  }
})

test('R3 en R4: Gezinsplan laadt al zijn bestanden onder /gezinsplan/, en niets buiten de origin', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  const paden: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol.startsWith('http')) paden.push(u.pathname)
  })
  await page.goto('/gezinsplan/')
  await gezinsplanKlaar(page)
  await page.waitForLoadState('networkidle')
  expect(paden.length).toBeGreaterThan(2)
  // Geen enkel verzoek naar /assets/, /images/, /favicon.svg … van de root (de launcher).
  expect(paden.filter((p) => !p.startsWith('/gezinsplan/'))).toEqual([])
  net.geenVerzoekenBuiten()
})

/*
 * R5 (B-51, shell.md §1.3): oude links met ?sessie= gaan strikt naar /gezinsplan/. Elk voorbeeld uit
 * de tabel; page.url() moet exact de verwachte URL zijn. In deze build (personal) toont Gezinsplan
 * met ?sessie= gewoon de app: het scherm "Je sessie is beëindigd" bestaat alleen in `shared` en is
 * getest in apps/gezinsplan/e2e/gedeeld-toestel.spec.ts.
 */
const DOORVERWIJZEN: [string, string][] = [
  ['/?sessie=beeindigd', '/gezinsplan/?sessie=beeindigd'],
  ['/?sessie=tabblad', '/gezinsplan/?sessie=tabblad'],
  ['/?sessie=gedeeld', '/gezinsplan/?sessie=gedeeld'],
  ['/index.html?sessie=beeindigd', '/gezinsplan/?sessie=beeindigd'],
]
const BLIJVEN = [
  '/?sessie=Beeindigd',
  '/?sessie=',
  '/?sessie=https://evil.example',
  '/?sessie=//evil.example',
  '/?sessie=%2F%2Fevil',
  '/?sessie=beeindigd&sessie=tabblad',
  '/?sessie=beeindigd&x=1',
  '/?foo=bar',
]

for (const [van, naar] of DOORVERWIJZEN) {
  test(`R5: ${van} gaat naar ${naar}`, async ({ page, baseURL }) => {
    const net = await bewaakNetwerk(page)
    const navigaties: string[] = []
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) navigaties.push(f.url())
    })
    await page.goto(van)
    await page.waitForURL(`${baseURL}${naar}`)
    await gezinsplanKlaar(page)
    expect(page.url()).toBe(`${baseURL}${naar}`)
    // Enkel de oude link en de bestemming, beide op dezelfde origin.
    for (const url of navigaties) expect(new URL(url).origin).toBe(baseURL)
    net.geenVerzoekenBuiten()
  })
}

for (const van of BLIJVEN) {
  test(`R5: ${van} blijft op de launcher, zonder navigatie`, async ({ page, baseURL }) => {
    const net = await bewaakNetwerk(page)
    await page.goto(van)
    await launcherKlaar(page)
    expect(page.url()).toBe(new URL(van, baseURL).href)
    net.geenVerzoekenBuiten()
  })
}

test('R5: /gezinsplan/?sessie=beeindigd wordt niet doorgestuurd', async ({ page, baseURL }) => {
  const net = await bewaakNetwerk(page)
  await page.goto('/gezinsplan/?sessie=beeindigd')
  await gezinsplanKlaar(page)
  expect(page.url()).toBe(`${baseURL}/gezinsplan/?sessie=beeindigd`)
  net.geenVerzoekenBuiten()
})

/*
 * C1 (shell.md §9.5): een fetch naar een niet-toegelaten domein wordt geblokkeerd op / en op
 * /gezinsplan/, ook zonder de CSP-header (vergeten Edge Rule): dan houdt de meta-CSP het tegen.
 */
for (const zonderHeader of [false, true]) {
  test(`C1: fetch naar een niet-toegelaten domein is geblokkeerd op / en /gezinsplan/${zonderHeader ? ', ook zonder CSP-header' : ''}`, async ({ page }) => {
    const net = await bewaakNetwerk(page)
    if (zonderHeader) {
      await page.route(
        (url) => ['/', '/gezinsplan/'].includes(url.pathname) && url.hostname === 'localhost',
        async (route) => {
          const response = await route.fetch()
          const headers = { ...response.headers() }
          delete headers['content-security-policy']
          await route.fulfill({ response, headers })
        },
      )
    }
    for (const pad of ['/', '/gezinsplan/']) {
      const res = await page.goto(pad)
      if (zonderHeader) expect(res!.headers()['content-security-policy'], pad).toBeUndefined()
      const uitkomst = await page.evaluate(async () => {
        try {
          await fetch('https://geblokkeerd.example/x', { method: 'POST', body: 'fictief' })
          return 'gelukt'
        } catch (e) {
          return (e as Error).name
        }
      })
      expect(uitkomst, pad).toBe('TypeError')
    }
    net.geenVerzoekenBuiten()
  })
}
