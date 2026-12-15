import { expect, test } from '@playwright/test'
import { bewaakNetwerk, databases, openLauncher } from './shell'

// #106, ADR-0007, B-01: legt een ander tabblad `shared` op (bericht `gedeeld` op het sessiekanaal
// van Gezinsplan), dan wist de shell in `personal` alles en herlaadt ze in `shared`.

test('een escalatie in een ander tabblad wist de shell en herlaadt ze in shared', async ({ context, page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await page.getByRole('button', { name: 'Instellingen' }).click()
  await page.getByRole('dialog', { name: 'Instellingen' }).getByRole('radio', { name: 'Donker' }).check()
  expect(await page.evaluate(() => localStorage.length)).toBeGreaterThan(0)
  await expect(page.getByText(/Gedeeld toestel/)).toHaveCount(0)

  const ander = await context.newPage()
  await openLauncher(ander)
  const herladen = page.waitForEvent('load')
  await ander.evaluate(() => {
    const kanaal = new BroadcastChannel('gezinsplan-sessie')
    kanaal.postMessage({ type: 'gedeeld' })
    kanaal.close()
  })
  await herladen
  await expect(page.getByText(/Gedeeld toestel/)).toBeVisible()
  await expect(page.locator('.recent')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  expect(await databases(page)).toEqual([])
  net.geenVerzoekenBuiten()
})
