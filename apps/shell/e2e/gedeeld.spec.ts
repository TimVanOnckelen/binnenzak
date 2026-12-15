import { expect, test } from '@playwright/test'
import { axeOvertredingen, bewaakNetwerk, databases, openLauncher } from './shell'

// #106 in de modus gedeeld toestel (ADR-0007, B-01), tegen de tweede build met
// e2e/fixtures/config.gedeeld.json (playwright.config.ts).

test('geen recente lijst, geen binnenzak-recent, en restanten worden bij de start gewist', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await expect(page.getByText(/Gedeeld toestel/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Recent geopend' })).toHaveCount(0)
  await expect(page.locator('.recent')).toHaveCount(0)
  expect(await databases(page)).not.toContain('binnenzak-recent')
  expect(await databases(page)).toEqual([])

  // Een restant van een vorige sessie: de start wist het zonder het te lezen.
  await page.evaluate(() => localStorage.setItem('binnenzak_thema', 'donker'))
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  net.geenVerzoekenBuiten()
})

test('het thema wijzigt alleen in het geheugen, en het opslagveld is uitgeschakeld', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await page.getByRole('button', { name: 'Instellingen' }).click()
  const dialoog = page.getByRole('dialog', { name: 'Instellingen' })
  await dialoog.getByRole('radio', { name: 'Donker' }).check()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(dialoog.getByRole('radio', { name: 'Op dit toestel' })).toBeDisabled()
  await expect(dialoog).toContainText('Dit is een gedeeld toestel.')
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
  expect(await axeOvertredingen(page)).toEqual([])
  await page.reload()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  expect(await databases(page)).toEqual([])
  net.geenVerzoekenBuiten()
})

test('afmelden in een ander tabblad wist ook sessionStorage en herlaadt', async ({ context, page }) => {
  await openLauncher(page)
  await page.evaluate(() => sessionStorage.setItem('msal.e2e', 'fictief'))
  const ander = await context.newPage()
  await openLauncher(ander)
  const herladen = page.waitForEvent('load')
  await ander.evaluate(() => {
    const kanaal = new BroadcastChannel('gezinsplan-sessie')
    kanaal.postMessage({ type: 'beeindigd' })
    kanaal.close()
  })
  await herladen
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
})

test('na 15 minuten inactiviteit: eerst een waarschuwing, dan wissen en herladen (shell.md §4.5)', async ({ page }) => {
  await page.clock.install()
  await openLauncher(page)
  await page.evaluate(() => sessionStorage.setItem('msal.e2e', 'fictief'))
  await page.clock.fastForward('14:00')
  const waarschuwing = page.getByRole('alertdialog', { name: 'Werk je nog verder?' })
  await expect(waarschuwing).toBeVisible()
  await expect(waarschuwing.getByRole('button', { name: 'Ik werk verder' })).toBeFocused()
  expect(await axeOvertredingen(page)).toEqual([])
  const herladen = page.waitForEvent('load')
  await page.clock.fastForward('01:00')
  await herladen
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0)
})

// #107 deel 1, shell.md §3.3 en §9.3 K3.
test('K3: "Gratis" schrijft niets naar localStorage; na herladen opnieuw het kiesscherm', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Hoe wil je binnenzak gebruiken?' })).toBeVisible()
  await expect(page.getByText(/je keuze geldt alleen tot je deze pagina sluit/)).toBeVisible()
  expect(await axeOvertredingen(page)).toEqual([])
  await page.getByRole('button', { name: 'Gratis, zonder account' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Je apps' })).toBeVisible()
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Hoe wil je binnenzak gebruiken?' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  net.geenVerzoekenBuiten()
})

/*
 * S4 (#108, ADR-0017, shell.md §7.4): in `shared` is er geen service worker. De build registreert
 * er geen, en een worker die er nog staat (bv. van vóór de modus `shared`), heft de start op, samen
 * met Cache Storage. e2e/fixtures/sw-test.js staat in deze build als /sw.js (playwright.config.ts).
 */
test.describe('S4: geen service worker in shared', () => {
  test.use({ serviceWorkers: 'allow' })

  const stand = (page: import('@playwright/test').Page) =>
    page.evaluate(async () => ({
      registraties: (await navigator.serviceWorker.getRegistrations()).length,
      caches: await caches.keys(),
    }))

  test('de launcher registreert geen worker', async ({ page }) => {
    await openLauncher(page)
    // Even wachten: een registratie zou asynchroon na de weergave komen.
    await page.waitForTimeout(500)
    expect(await stand(page)).toEqual({ registraties: 0, caches: [] })
  })

  test('een bestaande worker en zijn cache zijn na de start weg', async ({ page }) => {
    await openLauncher(page)
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
    })
    await expect.poll(() => stand(page)).toEqual({ registraties: 1, caches: ['binnenzak-shell-test'] })
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect.poll(() => stand(page)).toEqual({ registraties: 0, caches: [] })
  })
})
