import { expect, test } from '@playwright/test'
import { axeOvertredingen, bewaakNetwerk, databases, openLauncher, uuid, zetRecent } from './shell'

// #106 deel 2 (shell.md §5.3, B-30): alleen app en tijdstip, Vergeten en Lijst wissen blijven na
// herladen, openen via sessionStorage.

test('Vergeten en Lijst wissen blijven na herladen; de lijst is een lijst', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await zetRecent(page, [
    { key: uuid(1), at: '2026-12-15T13:05:00.000Z' },
    { key: uuid(2), at: '2026-12-14T08:30:00.000Z' },
    { key: uuid(3), at: '2026-12-13T08:30:00.000Z' },
  ])
  await page.reload()
  const lijst = page.getByRole('region', { name: 'Recent geopend' }).getByRole('list')
  await expect(lijst.getByRole('listitem')).toHaveCount(3)
  // Datum in nl-BE, geen titel en geen ID in de tekst.
  await expect(lijst.getByRole('listitem').first()).toContainText(/Gezinsplan, laatst geopend op \d{2}\/\d{2}\/\d{4} om \d{2}:\d{2}/)
  await expect(page.locator('main')).not.toContainText(uuid(1))
  expect(await axeOvertredingen(page)).toEqual([])

  await lijst.getByRole('listitem').first().getByRole('button', { name: /^Vergeten/ }).click()
  await expect(lijst.getByRole('listitem')).toHaveCount(2)
  await page.reload()
  await expect(page.locator('.recent-list > li')).toHaveCount(2)

  await page.getByRole('button', { name: 'Lijst wissen' }).click()
  await expect(page.getByText('Je hebt op dit toestel nog niets geopend.')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Je hebt op dit toestel nog niets geopend.')).toBeVisible()
  await expect(page.locator('.recent-list > li')).toHaveCount(0)
  net.geenVerzoekenBuiten()
})

test('een verwijzing openen zet binnenzak_open en navigeert naar /gezinsplan/ zonder ID in de URL', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await zetRecent(page, [{ key: uuid(7), at: '2026-12-15T13:05:00.000Z' }])
  await page.reload()
  // Een lokale stand-in voor Gezinsplan, zonder netwerk (page.route beantwoordt het verzoek in de
  // testbrowser). Waarom niet de echte app (sinds #108 in deze preview): die leest binnenzak_open
  // meteen en wist het; hier bewijzen we wat de launcher schrijft. Het echte openen staat in
  // verhuizing.spec.ts (V4).
  await page.route((url) => url.hostname === 'localhost' && url.pathname === '/gezinsplan/', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stand-in</title><p>stand-in</p>' }),
  )
  await page.locator('.recent-list a').first().click()
  await page.waitForURL('**/gezinsplan/')
  expect(new URL(page.url()).pathname).toBe('/gezinsplan/')
  expect(page.url()).not.toContain(uuid(7))
  // Hetzelfde tabblad: sessionStorage van de launcher is er nog.
  const open = await page.evaluate(() => sessionStorage.getItem('binnenzak_open'))
  expect(JSON.parse(open!)).toEqual({ app: 'gezinsplan', key: uuid(7) })
  net.geenVerzoekenBuiten()
})

test('in personal maakt de launcher alleen binnenzak-recent aan, nooit de database van een app', async ({ page }) => {
  await openLauncher(page)
  await expect(page.getByRole('region', { name: 'Recent geopend' })).toBeVisible()
  expect(await databases(page)).toEqual(['binnenzak-recent'])
})
