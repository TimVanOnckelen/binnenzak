import { expect, test } from '@playwright/test'
import { bewaakNetwerk, databases, openLauncher, uuid, zetRecent } from './shell'

// #106 deel 3 (shell.md §6, §9.4 I1 en I2).

test('thema en standaardopslag blijven na herladen', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await page.getByRole('button', { name: 'Instellingen' }).click()
  const dialoog = page.getByRole('dialog', { name: 'Instellingen' })
  await dialoog.getByRole('radio', { name: 'Donker' }).check()
  await dialoog.getByRole('radio', { name: 'Op dit toestel' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Instellingen' }).click()
  await expect(dialoog.getByRole('radio', { name: 'Donker' })).toBeChecked()
  await expect(dialoog.getByRole('radio', { name: 'Op dit toestel' })).toBeChecked()
  expect(await page.evaluate(() => [localStorage.getItem('binnenzak_thema'), localStorage.getItem('binnenzak_opslag')])).toEqual([
    'donker',
    'toestel',
  ])
  net.geenVerzoekenBuiten()
})

test('de instellingen zijn met het toetsenbord bedienbaar', async ({ page }) => {
  await openLauncher(page)
  // Na de keuze op het kiesscherm staat de focus op de h1 (#107); herladen geeft een start zoals
  // die van een terugkerende gebruiker, met de focus bovenaan de pagina.
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Je apps' })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Instellingen' })).toBeFocused()
  await page.keyboard.press('Enter')
  const dialoog = page.getByRole('dialog', { name: 'Instellingen' })
  await expect(dialoog).toBeVisible()
  // De focus zit in de dialoog (focusval van showModal).
  expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true)
  await dialoog.getByRole('radio', { name: 'Licht' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(dialoog.getByRole('radio', { name: 'Donker' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(dialoog).toBeHidden()
})

test('Alles wissen vraagt bevestiging en laat IndexedDB, beide storages en Cache Storage leeg', async ({ page }) => {
  const net = await bewaakNetwerk(page)
  await openLauncher(page)
  await zetRecent(page, [{ key: uuid(1), at: '2026-12-15T13:05:00.000Z' }])
  await page.evaluate(async () => {
    // De databases van de apps, alsof Gezinsplan en Signaleringsplan (#186) er al waren (de shell
    // opent ze zelf nooit).
    for (const naam of ['binnenzak-gezinsplan', 'binnenzak-signaleringsplan', 'binnenzak-signaleringsplan-sleutels']) {
      await new Promise<void>((resolve) => {
        const req = indexedDB.open(naam, 1)
        req.onupgradeneeded = () => req.result.createObjectStore('documents')
        req.onsuccess = () => {
          req.result.close()
          resolve()
        }
      })
    }
    localStorage.setItem('binnenzak_thema', 'donker')
    localStorage.setItem('gezinsplan_page_size', 'A4')
    sessionStorage.setItem('binnenzak_open', '{}')
    await caches.open('x')
  })
  await page.reload()
  await expect(page.locator('.recent-list > li')).toHaveCount(1)

  await page.getByRole('button', { name: 'Instellingen' }).click()
  const dialoog = page.getByRole('dialog', { name: 'Instellingen' })

  // Eerst annuleren: niets gewist.
  page.once('dialog', (d) => d.dismiss())
  await dialoog.getByRole('button', { name: 'Alles wissen op dit toestel' }).click()
  expect(await databases(page)).toEqual(
    expect.arrayContaining(['binnenzak-gezinsplan', 'binnenzak-signaleringsplan', 'binnenzak-signaleringsplan-sleutels']),
  )

  let vraag = ''
  page.once('dialog', (d) => {
    vraag = d.message()
    void d.accept()
  })
  await dialoog.getByRole('button', { name: 'Alles wissen op dit toestel' }).click()
  // Na een gelukt wissen sluit de dialoog en volgt meteen het kiesscherm met de melding (#107):
  // ook de keuze gratis is weg.
  await expect(dialoog).toBeHidden()
  await expect(page.getByRole('heading', { level: 1, name: 'Hoe wil je binnenzak gebruiken?' })).toBeVisible()
  await expect(page.getByRole('main').getByRole('status')).toHaveText('Alles van binnenzak op dit toestel is gewist.')
  expect(vraag).toContain('OneDrive')
  expect(await databases(page)).toEqual([])
  expect(
    await page.evaluate(async () => ({
      local: localStorage.length,
      session: sessionStorage.length,
      caches: (await caches.keys()).length,
    })),
  ).toEqual({ local: 0, session: 0, caches: 0 })
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  // Ook na herladen: ook de keuze gratis is gewist, dus eerst het kiesscherm (#107). Daarna is de
  // lijst leeg; enkel binnenzak-recent komt terug (leeg) zodra ze gelezen wordt.
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Hoe wil je binnenzak gebruiken?' })).toBeVisible()
  await page.getByRole('button', { name: 'Gratis, zonder account' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Je apps' })).toBeVisible()
  await expect(page.locator('.recent-list > li')).toHaveCount(0)
  net.geenVerzoekenBuiten()
})
