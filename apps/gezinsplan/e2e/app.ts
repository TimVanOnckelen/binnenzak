import type { Page } from '@playwright/test'

/**
 * Opent de app en gaat voorbij het startscherm (#104): zonder bewaard plan toont de app eerst het
 * startscherm, en de meeste tests willen meteen het plan. Met een bewaard plan opent dat vanzelf.
 */
export async function openApp(page: Page, url = './') {
  await page.goto(url)
  await page.locator('main.start, .workspace').first().waitFor({ state: 'attached' })
  // Tijdens het laden staat de werkruimte er al, maar nog zonder plan en zonder startscherm.
  await page.locator('.editor-pane .loading').waitFor({ state: 'detached' })
  const start = page.locator('main.start')
  if (await start.isVisible()) await start.getByRole('button', { name: 'Nieuw plan', exact: true }).click()
  await page.locator('.workspace').waitFor({ state: 'attached' })
  await page.locator('main.start').waitFor({ state: 'detached' })
}
