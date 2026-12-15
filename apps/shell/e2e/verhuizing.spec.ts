import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { DIST_NIEUW, DIST_OUD, GEZINSPLAN_DIR, SHELL_DIR, startPreview, vrijePoort } from './servers'
import { LAUNCHER_TITEL, bewaakNetwerk, databases, kiesGratisAlsNodig } from './shell'

/*
 * De verhuizing van Gezinsplan van / naar /gezinsplan/ (#108, shell.md §2.4 en §9.1).
 * Dezelfde origin, dus dezelfde opslag: een bestaand plan moet zonder migratie terug te vinden zijn.
 * Alleen fictieve gegevens; geen verzoek buiten localhost.
 */

const naamVeld = (page: Page) => page.locator('#member-name')

async function bestand(page: Page, item: string) {
  await page.getByRole('button', { name: 'Bestand', exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** Maakt in Gezinsplan (op `url`) een nieuw plan met een herkenbare naam en wacht tot het bewaard is. */
async function planMetNaam(page: Page, url: string, naam: string) {
  await page.goto(url)
  await page.locator('main.start, .workspace').first().waitFor({ state: 'attached' })
  const start = page.locator('main.start')
  if (await start.isVisible()) await start.getByRole('button', { name: 'Nieuw plan', exact: true }).click()
  else await bestand(page, 'Nieuw plan')
  await naamVeld(page).fill(naam)
  await expect(page.locator('.storage-badge')).toContainText('bewaard om')
}

/*
 * V5 en S6 (AC #108): de echte overgang. Eerst de oude build (Gezinsplan met base /, zoals vóór
 * #108) op http://localhost:<poort>/, dan op dezelfde poort de nieuwe dist/. De persistente context
 * houdt de opslag van de browser bij, zoals een echt profiel; alleen de server wisselt.
 * Chromium en WebKit (B-52).
 */
test.describe('V5 en S6: van de oude build op / naar de nieuwe build', () => {
  test.use({ serviceWorkers: 'allow' })

  test('een plan van de oude build staat op /gezinsplan/; de launcher slaat het kiesscherm over; precies één worker', async ({ playwright, browserName }, testInfo) => {
    const browserType = playwright[browserName]
    test.setTimeout(120_000)
    const NAAM = 'Verhuistest Fictief'
    const poort = await vrijePoort()
    const profiel = mkdtempSync(join(tmpdir(), 'binnenzak-v5-'))
    const context = await browserType.launchPersistentContext(profiel, {
      channel: testInfo.project.use.channel,
      serviceWorkers: 'allow',
      ...(testInfo.project.use.viewport ? { viewport: testInfo.project.use.viewport } : {}),
    })
    let server = await startPreview({ cwd: GEZINSPLAN_DIR, outDir: DIST_OUD, poort, base: '/' })
    try {
      const page = context.pages()[0] ?? (await context.newPage())
      const net = await bewaakNetwerk(page)
      page.on('dialog', (d) => d.accept())

      // 1. De oude build: Gezinsplan op /.
      await planMetNaam(page, `${server.url}/`, NAAM)
      expect(await databases(page)).toEqual(expect.arrayContaining(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels', 'binnenzak-recent']))

      // 2. De deploy: dezelfde origin, de nieuwe build.
      await server.stop()
      server = await startPreview({ cwd: SHELL_DIR, outDir: DIST_NIEUW, poort })

      // 3. Gezinsplan op /gezinsplan/ opent het plan, zonder migratie (shell.md §2.4).
      await page.goto(`${server.url}/gezinsplan/`)
      await expect(naamVeld(page)).toHaveValue(NAAM)

      // 4. De launcher op /: geen kiesscherm (B-48), met de recente verwijzing, zonder titel.
      await page.goto(`${server.url}/`)
      await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeVisible()
      const recent = page.getByRole('region', { name: 'Recent geopend' })
      await expect(recent.getByRole('listitem')).toHaveCount(1)
      await expect(recent).toContainText(/Gezinsplan, laatst geopend op/)
      await expect(page.locator('main')).not.toContainText(NAAM)

      // 5. S6: na / en /gezinsplan/ precies één registratie, scope /, actief op /sw.js.
      const regs = await page.evaluate(async () => {
        await navigator.serviceWorker.ready
        return (await navigator.serviceWorker.getRegistrations()).map((r) => ({ scope: r.scope, script: r.active?.scriptURL ?? null }))
      })
      expect(regs).toEqual([{ scope: `${server.url}/`, script: `${server.url}/sw.js` }])
      await page.goto(`${server.url}/gezinsplan/`)
      await expect(naamVeld(page)).toHaveValue(NAAM)
      expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(1)
      net.geenVerzoekenBuiten()
    } finally {
      await context.close()
      await server.stop()
      rmSync(profiel, { recursive: true, force: true })
    }
  })
})

/* V1, V2 en V4 (shell.md §9.1), tegen de samengevoegde build (poort 4178). */

test('V1: een plan uit /gezinsplan/ staat in de opslag van de origin; de tegel opent het', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  page.on('dialog', (d) => d.accept())
  await planMetNaam(page, '/gezinsplan/', 'Tegeltest Fictief')
  await page.goto('/')
  await kiesGratisAlsNodig(page)
  expect(await databases(page)).toEqual(expect.arrayContaining(['binnenzak-gezinsplan', 'binnenzak-gezinsplan-sleutels']))
  await page.getByRole('link', { name: /Gezinsplan/ }).first().click()
  await page.waitForURL('**/gezinsplan/')
  await expect(naamVeld(page)).toHaveValue('Tegeltest Fictief')
  net.geenVerzoekenBuiten()
})

test('V2: een plan van vóór #11 in localStorage, gezet op /, verschijnt op /gezinsplan/ en de sleutel is weg', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  const fixture = fileURLToPath(new URL('../../../packages/core/fixtures/import/autosave.json', import.meta.url))
  await page.goto('/')
  await kiesGratisAlsNodig(page)
  await page.evaluate((tekst) => localStorage.setItem('gezinsplan_autosave', tekst), readFileSync(fixture, 'utf8'))
  await page.goto('/gezinsplan/')
  await expect(naamVeld(page)).toHaveValue('Sam')
  expect(await page.evaluate(() => localStorage.getItem('gezinsplan_autosave'))).toBeNull()
  net.geenVerzoekenBuiten()
})

test('V4: een recente verwijzing in de launcher opent dat plan op /gezinsplan/, zonder ID in de URL', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  page.on('dialog', (d) => d.accept())
  await planMetNaam(page, '/gezinsplan/', 'Recenttest Fictief')
  await page.goto('/')
  await kiesGratisAlsNodig(page)
  const items = page.getByRole('region', { name: 'Recent geopend' }).getByRole('listitem')
  await expect(items).toHaveCount(1)
  // Openen via de overdracht (shell.md §2.3): sessionStorage, niet de URL.
  await items.first().getByRole('link').click()
  await page.waitForURL('**/gezinsplan/')
  await expect(naamVeld(page)).toHaveValue('Recenttest Fictief')
  expect(new URL(page.url()).pathname).toBe('/gezinsplan/')
  expect(page.url()).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
  expect(await page.evaluate(() => sessionStorage.getItem('binnenzak_open'))).toBeNull()
  net.geenVerzoekenBuiten()
})
