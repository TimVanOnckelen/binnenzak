import { expect, test } from '@playwright/test'
import { openApp } from './app'

/* #134: huisstijl in de kop, en iconen zonder verzoek naar een extern domein. Alleen fictieve gegevens. */

test('de kop toont het logo en "binnenzak" en de app-naam; de titel van het document blijft vast', async ({ page }) => {
  const extern: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (!['localhost', '127.0.0.1'].includes(u.hostname) && u.protocol.startsWith('http')) extern.push(r.url())
  })
  await openApp(page)
  const kop = page.getByRole('banner')
  await expect(kop.locator('svg.logo')).toBeVisible()
  await expect(kop.locator('.wordmark')).toHaveText('binnenzak Gezinsplan')
  await expect(page).toHaveTitle('Gezinsplan')
  expect(await page.locator('header [title]:not(button)').count()).toBe(0)
  for (const href of ['/favicon.svg', '/apple-touch-icon.png', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png']) {
    const res = await page.request.get(href)
    expect(res.ok(), href).toBe(true)
  }
  expect(extern).toEqual([])
})

for (const width of [360, 768]) {
  test(`geen horizontale scrollbalk op ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openApp(page)
    const breed = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(breed).toBe(false)
  })
}

test('de weergaveknoppen werken met Tab, Enter en Spatie en tonen de stand met aria-pressed', async ({ page }) => {
  await openApp(page)
  const nav = page.getByRole('navigation', { name: 'Weergave' })
  const overzicht = nav.getByRole('button', { name: 'Overzicht' })
  const stap = nav.getByRole('button', { name: 'Stap voor stap' })
  await expect(overzicht).toHaveAttribute('aria-pressed', 'true')
  await expect(stap).toHaveAttribute('aria-pressed', 'false')
  await overzicht.focus()
  await page.keyboard.press('Tab')
  await expect(stap).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(stap).toHaveAttribute('aria-pressed', 'true')
  await expect(overzicht).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Shift+Tab')
  await expect(overzicht).toBeFocused()
  await page.keyboard.press('Space')
  await expect(overzicht).toHaveAttribute('aria-pressed', 'true')
  await expect(stap).toHaveAttribute('aria-pressed', 'false')
})
