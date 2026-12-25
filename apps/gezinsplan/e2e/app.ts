import type { Page } from '@playwright/test'

/**
 * Opent de app en gaat voorbij het startscherm (#104): zonder bewaard plan toont de app eerst het
 * startscherm, en de meeste tests willen meteen het plan. Met een bewaard plan opent dat vanzelf.
 */
export async function openApp(page: Page, url = '/') {
  await page.goto(url)
  await page.locator('main.start, .workspace').first().waitFor({ state: 'attached' })
  // Tijdens het laden staat de werkruimte er al, maar nog zonder plan en zonder startscherm.
  await page.locator('.editor-pane .loading').waitFor({ state: 'detached' })
  const start = page.locator('main.start')
  if (await start.isVisible()) await start.getByRole('button', { name: 'Nieuw plan', exact: true }).click()
  await page.locator('.workspace').waitFor({ state: 'attached' })
  await page.locator('main.start').waitFor({ state: 'detached' })
}

/**
 * Eén ding tegelijk (B-72): de werkruimte toont het plan (Schrijven) of het blad (Bekijken). Tests die de
 * mindmap of een andere weergave gebruiken, kiezen eerst Bekijken; tests die in het plan typen, Schrijven.
 */
export async function toonBlad(page: Page) {
  await page.locator('.pane-switch').getByRole('button', { name: 'Bekijken', exact: true }).click()
  await page.locator('.preview-pane:not([inert])').waitFor({ state: 'attached' })
  // Het blad past zich aan zijn echte maat aan (ResizeObserver): wacht tot dat gebeurd is.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
}

export async function toonPlan(page: Page) {
  await page.locator('.pane-switch').getByRole('button', { name: 'Schrijven', exact: true }).click()
  await page.locator('.editor-pane:not([hidden])').waitFor({ state: 'attached' })
}
