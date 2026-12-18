import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { metExtraOnderdelen, metKoppen } from '../src/import/fixtures.testkit'

/*
 * #193: de import uit Word leest het bestand in de browser. Er is geen enkel verzoek buiten de app
 * zelf (ADR-0001): alleen het lazy geladen script van dezelfde origin mag voorbijkomen, en een macro
 * of ingesloten bestand in het document doet niets. Alleen een fictief document.
 */

const nl = JSON.parse(readFileSync(new URL('../src/i18n/nl-BE.json', import.meta.url), 'utf8')) as Record<string, string>

test('importeren uit Word geeft een voorstel zonder verkeer buiten de eigen origin', async ({ page }) => {
  await page.goto('/signaleringsplan/')
  const verzoeken: string[] = []
  page.on('request', (r) => verzoeken.push(r.url()))
  const docx = metExtraOnderdelen(await metKoppen(), { 'word/vbaProject.bin': 'Sub AutoOpen()', 'word/embeddings/oleObject1.bin': 'ingesloten' })

  await page.locator('input[type="file"]').setInputFiles({
    name: 'fictief.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(docx),
  })
  const dialoog = page.getByRole('dialog', { name: nl['import.titel']! })
  await expect(dialoog).toBeVisible()
  await expect(dialoog).toContainText('Zingt zacht tijdens het spelen')
  await expect(dialoog).not.toContainText('AutoOpen')

  // Het toetsenbord: Tab blijft in het venster, Escape annuleert en de focus gaat terug naar de knop.
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => document.activeElement?.closest('dialog') !== null)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialoog).toBeHidden()
  // De importknop staat in het (dichte) menu Bestand: de focus gaat naar de menuknop.
  await expect(page.getByRole('button', { name: nl['menu.bestand']!, exact: true })).toBeFocused()

  const buiten = verzoeken.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:') && new URL(u).origin !== new URL(page.url()).origin)
  expect(buiten).toEqual([])
})
