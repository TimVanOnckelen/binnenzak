import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { openApp } from './app'

/*
 * #28, B-02: de PDF voor het dossier wordt lokaal gemaakt (ADR-0001): geen enkel netwerkverzoek
 * tijdens het exporteren, en de tekst staat als echte tekst in het bestand.
 */
test('PDF-export maakt een dossier-PDF zonder netwerkverzoek', async ({ page }, info) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: /Voorbeeldplan laden/ }).click()
  await page.locator('.pv-card').first().waitFor()

  const verzoeken: string[] = []
  page.on('request', (r) => verzoeken.push(r.url()))
  await page.getByRole('button', { name: 'Bestand' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Exporteren als PDF/ }).click()])
  const pad = info.outputPath('plan.pdf')
  await download.saveAs(pad)
  // Statusmelding (WCAG 4.1.3): in de live-regio, zonder de focus te verplaatsen.
  await expect(page.getByRole('status').filter({ hasText: 'De PDF is klaar.' })).toBeVisible()
  await expect(page.getByText('De PDF kon niet gemaakt worden.')).toHaveCount(0)
  if (process.env.PDF_COPY) await download.saveAs(process.env.PDF_COPY)

  expect(download.suggestedFilename()).toMatch(/-gezinsplan\.pdf$/)
  expect(verzoeken.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([])
  const bytes = await readFile(pad)
  const text = bytes.toString('latin1')
  expect(text.startsWith('%PDF-1.7')).toBe(true)
  expect(text).toMatch(/Pagina 1 van 1/)
  expect(text).toMatch(/Versie van /)
})
