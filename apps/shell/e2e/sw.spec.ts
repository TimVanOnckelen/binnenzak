import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { DIST_NIEUW, REPO, SHELL_DIR, buildIdVan, kopieMetAndereWorker, startPreview, vrijePoort } from './servers'
import { LAUNCHER_TITEL, kiesGratisAlsNodig } from './shell'

/*
 * De service worker in een echte browser (#108, ADR-0017, shell.md §7 en §9.6), tegen de
 * samengevoegde build. S4 (`shared`) staat in gedeeld.spec.ts. Alleen fictieve gegevens.
 */

test.use({ serviceWorkers: 'allow' })

/** De precache-lijst uit dist/sw.js, zoals scripts/maak-sw.mjs ze schreef. */
function precache(): string[] {
  const m = /var PRECACHE = (\[.*\])/.exec(readFileSync(join(DIST_NIEUW, 'sw.js'), 'utf8'))
  if (!m) throw new Error('PRECACHE niet gevonden in dist/sw.js')
  return JSON.parse(m[1]) as string[]
}

/** Wacht tot de worker actief is en zijn cache volledig gevuld heeft. */
async function workerKlaar(page: Page, aantal: number) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const namen = (await caches.keys()).filter((n) => n.startsWith('binnenzak-shell-'))
        return namen.length === 1 ? (await (await caches.open(namen[0])).keys()).length : -1
      }),
    )
    .toBe(aantal)
}

/** Een externe verzoek laat de test falen, ook een verzoek van de worker zelf (context.route). */
async function geenVerzoekenBuiten(page: Page) {
  const buiten: string[] = []
  await page.context().route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return route.continue()
    buiten.push(u.host)
    return route.abort()
  })
  return () => expect(buiten).toEqual([])
}

test('S1: na een eerste bezoek werken / en /gezinsplan/ ook offline', async ({ page, context }) => {
  const controle = await geenVerzoekenBuiten(page)
  await page.goto('/')
  await kiesGratisAlsNodig(page)
  await workerKlaar(page, precache().length)
  await context.setOffline(true)
  try {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeVisible()
    await page.goto('/gezinsplan/')
    await expect(page).toHaveTitle('Gezinsplan')
    await page.locator('main.start, .workspace').first().waitFor({ state: 'attached' })
  } finally {
    await context.setOffline(false)
  }
  controle()
})

test('S2: Cache Storage bevat alleen paden uit de precache-lijst, van de eigen origin, zonder querystring', async ({ page, baseURL }) => {
  await page.goto('/')
  await kiesGratisAlsNodig(page)
  const lijst = precache()
  await workerKlaar(page, lijst.length)
  // Wat extra verkeer: een navigatie met querystring en de app zelf.
  await page.goto('/gezinsplan/?sessie=beeindigd')
  await page.locator('main.start, .workspace').first().waitFor({ state: 'attached' })
  const inhoud = await page.evaluate(async () => {
    const uit: Record<string, string[]> = {}
    for (const naam of await caches.keys()) uit[naam] = (await (await caches.open(naam)).keys()).map((r) => r.url)
    return uit
  })
  expect(Object.keys(inhoud)).toEqual([`binnenzak-shell-${buildIdVan(DIST_NIEUW)}`])
  const urls = Object.values(inhoud)[0]
  for (const url of urls) {
    const u = new URL(url)
    expect(u.origin).toBe(baseURL)
    expect(u.search).toBe('')
  }
  expect(urls.map((u) => new URL(u).pathname).sort()).toEqual([...lijst].sort())
  // Geen bronkaarten en de worker zelf niet.
  expect(lijst.some((p) => p.endsWith('.map') || p === '/sw.js')).toBe(false)
})

test('S3: een verzoek naar de licentie-API gaat langs de worker heen en komt niet in de cache', async ({ page }) => {
  await page.goto('/')
  await kiesGratisAlsNodig(page)
  await workerKlaar(page, precache().length)
  await page.reload()
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  // Gemockt in de testbrowser: er gaat niets naar het echte api.binnenzak.be. page.route ziet een
  // verzoek alleen als de worker het niet zelf beantwoordt; zo bewijst de teller dat hij het liet passeren.
  let gezien = 0
  await page.context().route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (u.hostname === 'localhost') return route.continue()
    return route.abort()
  })
  await page.route('https://api.binnenzak.be/**', (route) => {
    gezien++
    return route.fulfill({ status: 200, body: 'nep', headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  const tekst = await page.evaluate(async () => (await fetch('https://api.binnenzak.be/v1/test')).text())
  expect(tekst).toBe('nep')
  expect(gezien).toBe(1)
  const urls = await page.evaluate(async () => {
    const uit: string[] = []
    for (const naam of await caches.keys()) for (const r of await (await caches.open(naam)).keys()) uit.push(r.url)
    return uit
  })
  expect(urls.filter((u) => !u.startsWith('http://localhost'))).toEqual([])
})

/*
 * S5: een volgende deploy. Een kopie van dist/ waarin alleen het build-ID van sw.js verschilt, op
 * dezelfde origin. Na het sluiten van alle tabbladen is er nog altijd precies één registratie, de
 * nieuwe worker is actief en de oude cache is weg.
 */
test('S5: na een nieuwe build en het sluiten van alle tabbladen is er één registratie en geen oude cache', async ({ browser }, testInfo) => {
  test.setTimeout(90_000)
  const poort = await vrijePoort()
  const kopie = kopieMetAndereWorker(join(REPO, 'node_modules', '.tmp', `dist-s5-${testInfo.project.name}`))
  const oudId = buildIdVan(DIST_NIEUW)
  let server = await startPreview({ cwd: SHELL_DIR, outDir: DIST_NIEUW, poort })
  const context = await browser.newContext({ serviceWorkers: 'allow' })
  try {
    let page = await context.newPage()
    await page.goto(`${server.url}/`)
    await kiesGratisAlsNodig(page)
    await workerKlaar(page, precache().length)
    expect(await page.evaluate(async () => caches.keys())).toEqual([`binnenzak-shell-${oudId}`])

    await server.stop()
    server = await startPreview({ cwd: SHELL_DIR, outDir: kopie.dir, poort })
    // De navigatie laat de browser /sw.js opnieuw ophalen; de nieuwe worker installeert en wacht.
    await page.goto(`${server.url}/gezinsplan/`)
    await expect
      .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/'))?.waiting !== null), { timeout: 20_000 })
      .toBe(true)
    // Zolang dit tabblad open is, blijft de oude worker actief (geen skip-waiting, ADR-0017).
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/'))?.active?.scriptURL)).toBe(`${server.url}/sw.js`)

    // Alle tabbladen dicht, dan een nieuw tabblad.
    await page.close()
    page = await context.newPage()
    await page.goto(`${server.url}/`)
    await expect
      .poll(
        () =>
          page.evaluate(async () => ({
            registraties: (await navigator.serviceWorker.getRegistrations()).length,
            caches: (await caches.keys()).filter((n) => n.startsWith('binnenzak-shell-')),
          })),
        { timeout: 30_000 },
      )
      .toEqual({ registraties: 1, caches: [`binnenzak-shell-${kopie.buildId}`] })
  } finally {
    await context.close()
    await server.stop()
    rmSync(kopie.dir, { recursive: true, force: true })
  }
})
