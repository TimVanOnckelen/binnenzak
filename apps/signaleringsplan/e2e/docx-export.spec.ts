import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

/*
 * #192: de Word-export maakt het bestand lokaal. Tijdens de export is er geen enkel verzoek buiten de
 * app zelf (ADR-0001): alleen het lazy geladen script van dezelfde origin mag voorbijkomen.
 */

const nl = JSON.parse(readFileSync(new URL('../src/i18n/nl-BE.json', import.meta.url), 'utf8')) as Record<string, string>

test('exporteren als Word geeft een .docx zonder verkeer buiten de eigen origin', async ({ page }) => {
  await page.goto('/signaleringsplan/')
  await page.getByRole('button', { name: nl['start.voorbeeld']! }).click()
  await page.getByRole('button', { name: nl['menu.weergave']!, exact: true }).click()
  await page.getByRole('button', { name: nl['app.afdrukken']! }).click()

  const verzoeken: string[] = []
  page.on('request', (r) => verzoeken.push(r.url()))
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: nl['docx.knop']! }).click()
  const bestand = await download
  expect(bestand.suggestedFilename()).toBe('signaleringsplan.docx')

  const pad = await bestand.path()
  const bytes = readFileSync(pad)
  expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK')
  const buiten = verzoeken.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:') && new URL(u).origin !== new URL(page.url()).origin)
  expect(buiten).toEqual([])
})
