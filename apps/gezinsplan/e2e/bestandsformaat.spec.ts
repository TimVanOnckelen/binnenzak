import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { openApp, toonBlad } from './app'
import { zonderFsa } from './fsa'

/*
 * #10, ADR-0003: bewaren als .binnenzak, opnieuw openen en alleen-lezen, in een echte browser
 * met de CSP aan (vite preview geeft de headers van Bunny mee). Alleen fictieve gegevens.
 *
 * Sinds #11 zonder File System Access API (zonderFsa): zo volgt Chrome de terugval met download
 * en upload, het pad van Safari en iOS. Het native pad test e2e/opslag.spec.ts.
 */

const fixture = (naam: string) => fileURLToPath(new URL(`../../../packages/core/fixtures/${naam}`, import.meta.url))

async function violations(page: Page) {
  return page.evaluate(() => (window as unknown as { __violations: unknown[] }).__violations)
}

test.beforeEach(async ({ page }) => {
  await zonderFsa(page)
  await page.addInitScript(() => {
    ;(window as unknown as { __violations: unknown[] }).__violations = []
    document.addEventListener('securitypolicyviolation', (e) => {
      ;(window as unknown as { __violations: unknown[] }).__violations.push(e.effectiveDirective)
    })
  })
  page.on('dialog', (d) => d.accept())
})

test('bewaren als .binnenzak en opnieuw openen geeft hetzelfde plan', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).click()
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
  const kaarten = await page.locator('.pv-card').count()

  await page.getByRole('button', { name: 'Bestand' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Bewaren als bestand' }).click()
  const bestand = await download
  expect(bestand.suggestedFilename()).toBe('Mika-gezinsplan.binnenzak')
  const tekst = readFileSync(await bestand.path(), 'utf8')
  expect(tekst.charCodeAt(0)).not.toBe(0xfeff)
  expect(tekst.endsWith('}\n')).toBe(true)
  expect(JSON.parse(tekst)).toMatchObject({ formatVersion: 1, app: 'gezinsplan', schemaVersion: 4, kind: 'document' })

  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: 'Nieuw plan' }).click()
  await expect(page.locator('.pv-card')).toHaveCount(0)

  await page.getByRole('button', { name: 'Bestand' }).click()
  const kiezer = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Openen…' }).click()
  await (await kiezer).setFiles(await bestand.path())
  await expect(page.locator('.pv-card')).toHaveCount(kaarten)
  await expect(page.locator('#member-name')).toHaveValue('Mika')
  expect(await violations(page)).toEqual([])
})

test('een oud .gpl-bestand opent nog', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  const kiezer = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Openen…' }).click()
  await (await kiezer).setFiles(fixture('import/plan.gpl'))
  await expect(page.locator('#member-name')).toHaveValue('Sam')
  // Twee aspecten en één subaspect.
  await expect(page.locator('.pv-card')).toHaveCount(3)
})

test('een plan van een nieuwere versie opent alleen-lezen, zonder editors en zonder bewaren', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  const kiezer = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Openen…' }).click()
  await (await kiezer).setFiles(fixture('toekomst/schema-99.binnenzak'))
  await expect(page.getByRole('heading', { name: 'Alleen lezen' })).toBeVisible()
  await expect(page.locator('#member-name')).toHaveCount(0)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await expect(page.getByRole('menuitem', { name: 'Bewaren als bestand' })).toBeDisabled()
  await page.keyboard.press('Escape')
  // Bedienbaar met het toetsenbord: terug naar het eigen plan.
  await page.getByRole('button', { name: 'Terug naar mijn plan' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Alleen lezen' })).toHaveCount(0)
  await expect(page.locator('#member-name')).toHaveValue('')
})

test('een bestand van een andere app wordt geweigerd met een vaste melding', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  const kiezer = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Openen…' }).click()
  await (await kiezer).setFiles(fixture('geldig/andere-app.binnenzak'))
  await expect(page.getByText('Dit bestand hoort bij een andere binnenzak-app.')).toBeVisible()
})
