import { expect, test, type Page } from '@playwright/test'
import { KIES_TITEL, LAUNCHER_TITEL, axeOvertredingen, geenHorizontaalScrollen } from './shell'

// #107 deel 1 (shell.md §3, §9.3 K1 en K2, §9.4 T3). K3 staat in gedeeld.spec.ts (build in `shared`).
// K4 (/gezinsplan/ zonder keuze) staat in de e2e van Gezinsplan: tot #108 serveert deze preview
// Gezinsplan niet onder /gezinsplan/.

/**
 * Telt elk verzoek, ook dat naar de eigen origin, en breekt elk verzoek buiten de origin af.
 * Waarom ook de eigen origin: K2 eist dat "Gratis" geen enkel verzoek doet, niet alleen geen
 * verzoek naar buiten.
 */
async function telVerzoeken(page: Page) {
  const alle: string[] = []
  const buiten: string[] = []
  await page.route('**', (route) => {
    const url = new URL(route.request().url())
    alle.push(url.pathname)
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue()
    buiten.push(url.host)
    return route.abort()
  })
  return { alle, buiten }
}

const kiesTitel = (page: Page) => page.getByRole('heading', { level: 1, name: KIES_TITEL })
const gratis = (page: Page) => page.getByRole('button', { name: 'Gratis, zonder account' })
const organisatie = (page: Page) => page.getByRole('button', { name: 'Aanmelden met je organisatie' })

test('K1: eerste start: het kiesscherm met beide keuzes; "Aanmelden" zegt "binnenkort"', async ({ page }) => {
  const net = await telVerzoeken(page)
  await page.goto('/')
  await expect(kiesTitel(page)).toBeVisible()
  await expect(gratis(page)).toBeVisible()
  await expect(organisatie(page)).toBeVisible()
  await expect(organisatie(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(organisatie(page)).toHaveAccessibleName(/^Aanmelden met je organisatie.*binnenkort$/)
  await expect(page.locator('.tiles')).toHaveCount(0)
  expect(net.buiten).toEqual([])
})

test('K2: "Gratis": nul verzoeken, launcher, binnenzak_gebruik = gratis, na herladen geen kiesscherm', async ({ page }) => {
  const net = await telVerzoeken(page)
  await page.goto('/')
  await expect(kiesTitel(page)).toBeVisible()
  // De eigen bestanden zijn geladen; vanaf hier mag er niets meer bijkomen.
  await page.waitForLoadState('networkidle')
  const voor = net.alle.length
  await gratis(page).click()
  await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeVisible()
  // De focus staat op de titel van de launcher (WCAG 2.4.3).
  await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeFocused()
  expect(net.alle.slice(voor)).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('binnenzak_gebruik'))).toBe('gratis')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeVisible()
  await expect(kiesTitel(page)).toHaveCount(0)
  expect(net.buiten).toEqual([])
})

test('een klik op "Aanmelden" doet niets en stuurt niets', async ({ page }) => {
  const net = await telVerzoeken(page)
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const voor = net.alle.length
  // force: Playwright weigert een klik op een knop met aria-disabled; een gebruiker kan wel klikken.
  await organisatie(page).click({ force: true })
  await expect(kiesTitel(page)).toBeVisible()
  expect(net.alle.slice(voor)).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('binnenzak_gebruik'))).toBeNull()
})

test('B-48: staat binnenzak-gezinsplan al op het toestel, dan geen kiesscherm', async ({ page }) => {
  await page.goto('/')
  await expect(kiesTitel(page)).toBeVisible()
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('binnenzak-gezinsplan', 1)
        req.onupgradeneeded = () => req.result.createObjectStore('meta')
        req.onsuccess = () => {
          req.result.close()
          resolve()
        }
        req.onerror = () => reject(req.error)
      }),
  )
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('binnenzak_gebruik'))).toBe('gratis')
})

test('T3: toetsenbord: Tab naar beide keuzes met zichtbare focus; Enter en Space kiezen "Gratis"', async ({ page }) => {
  for (const toets of ['Enter', 'Space']) {
    await page.goto('/')
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await expect(kiesTitel(page)).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(organisatie(page)).toBeFocused()
    // Een zichtbare focusring (WCAG 2.4.7): de outline uit de tokens.
    const ring = await organisatie(page).evaluate((el) => getComputedStyle(el).outlineStyle)
    expect(ring).toBe('solid')
    // Enter op de uitgeschakelde knop doet niets.
    await page.keyboard.press('Enter')
    await expect(kiesTitel(page)).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(gratis(page)).toBeFocused()
    await page.keyboard.press(toets)
    await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeFocused()
  }
})

test('T3: axe zonder fouten op het kiesscherm, in licht en donker', async ({ page }) => {
  await page.goto('/')
  await expect(kiesTitel(page)).toBeVisible()
  expect(await axeOvertredingen(page)).toEqual([])
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  expect(await axeOvertredingen(page)).toEqual([])
})

for (const { naam, viewport } of [
  { naam: 'smartphone 360×740', viewport: { width: 360, height: 740 } },
  { naam: 'tablet 820×1180', viewport: { width: 820, height: 1180 } },
]) {
  test.describe(naam, () => {
    test.use({ viewport, hasTouch: true, isMobile: false })

    test(`T3: bruikbaar met touch, zonder horizontaal scrollen, doelen ≥ 44 px`, async ({ page }) => {
      await page.goto('/')
      await expect(kiesTitel(page)).toBeVisible()
      await geenHorizontaalScrollen(page)
      for (const knop of [organisatie(page), gratis(page)]) {
        const box = (await knop.boundingBox())!
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box.width).toBeGreaterThanOrEqual(44)
      }
      await gratis(page).tap()
      await expect(page.getByRole('heading', { level: 1, name: LAUNCHER_TITEL })).toBeVisible()
      await geenHorizontaalScrollen(page)
    })
  })
}
