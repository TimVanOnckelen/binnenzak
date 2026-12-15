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
