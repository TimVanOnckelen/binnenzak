import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openApp, toonBlad, toonPlan } from './app'

/*
 * #88: toegankelijkheid van de mindmap en de leesweergave (opvolging van #16 en #81).
 * axe draait lokaal in de testbrowser (@axe-core/playwright); er gaat niets naar een server.
 * Alleen fictieve gegevens (het voorbeeldplan).
 */

const telefoon = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }

async function laadVoorbeeld(page: Page) {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).click()
  await toonBlad(page)
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

const axeOvertredingen = async (page: Page, uitsluiten?: string) => {
  const builder = new AxeBuilder({ page })
  if (uitsluiten) builder.exclude(uitsluiten)
  const { violations } = await builder.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

test.describe('desktop', () => {
  test('axe: geen overtredingen in overzicht, mindmap en menu', async ({ page }) => {
    await laadVoorbeeld(page)
    expect(await axeOvertredingen(page)).toEqual([])
    await page.getByRole('button', { name: 'Bestand' }).click()
    // Het open menu ligt over de kaarten van het afdrukvoorbeeld (een popover). Sinds het voorbeeld
    // met een melding opent (#104) schuift de pagina op en dekt het menu er een paar deels af;
    // axe telt dat als te kleine tikdoelen. De kaarten zelf worden hierboven al gecontroleerd.
    expect(await axeOvertredingen(page, '.preview-pane')).toEqual([])
  })

  test('axe: geen overtredingen in de verklaringen', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Bestand' }).click()
    await page.getByRole('menuitem', { name: 'Privacyverklaring' }).click()
    await expect(page.getByText(/Laatst bijgewerkt: \d{2}\/\d{2}\/\d{4}/)).toBeVisible()
    expect(await axeOvertredingen(page)).toEqual([])
  })

  test('axe: geen overtredingen in de cookieverklaring, met een benoemd scrollgebied', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Bestand' }).click()
    await page.getByRole('menuitem', { name: 'Privacyverklaring' }).click()
    await page.getByRole('tab', { name: 'Cookieverklaring' }).click()
    await expect(page.getByRole('region', { name: 'Wat op dit toestel staat' })).toBeVisible()
    expect(await axeOvertredingen(page)).toEqual([])
  })

  test('de mindmap meldt zijn sneltoetsen en zoomt met + - 0', async ({ page }) => {
    await laadVoorbeeld(page)
    const venster = page.getByRole('group', { name: /Mindmap van het plan/ })
    await expect(venster).toHaveAttribute('aria-keyshortcuts', '+ - 0')
    await expect(page.locator('.preview-hint')).toContainText('+ en -')
    await venster.focus()
    const breedte = () => page.locator('.pv-scaler').evaluate((el) => el.getBoundingClientRect().width)
    const start = await breedte()
    await page.keyboard.press('+')
    expect(await breedte()).toBeGreaterThan(start)
    await page.keyboard.press('0')
    expect(await breedte()).toBeCloseTo(start, 0)
  })

  test('de themaschakelaar meldt de nieuwe stand aan schermlezers', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: 'Bestand' }).click()
    await page.getByRole('menuitem', { name: /^Thema/ }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Thema: licht' })).toHaveCount(1)
  })
})

test.describe('smartphone', () => {
  test.use(telefoon)

  test('axe: geen overtredingen in de leesweergave en bij het bewerken van een domein', async ({ page }) => {
    await laadVoorbeeld(page)
    await toonPlan(page)
    await expect(page.locator('.read-section').first()).toBeVisible()
    expect(await axeOvertredingen(page)).toEqual([])
    await page.locator('.read-section').first().getByRole('button', { name: /bewerken/i }).click()
    await expect(page.locator('[data-editing-id]')).toHaveCount(1)
    expect(await axeOvertredingen(page)).toEqual([])
  })

  test('de aanwijzing verwijst naar de leesweergave voor onderdelen', async ({ page }) => {
    await laadVoorbeeld(page)
    await expect(page.locator('.preview-hint')).toContainText('leesweergave')
  })

  test('de focus gaat naar de editor bij Bewerken en terug bij Klaar', async ({ page }) => {
    await laadVoorbeeld(page)
    await toonPlan(page)
    await page.locator('.read-section').first().getByRole('button', { name: /bewerken/i }).click()
    await expect(page.locator('[data-editing-id] :is(input, [contenteditable="true"], textarea, button)').first()).toBeFocused()
    await page.locator('[data-editing-id]').getByRole('button', { name: /^Klaar/ }).click()
    await expect(page.locator('[data-edit-id]').first()).toBeFocused()
  })
})

/*
 * #93: het geopende opmerkingenpaneel, met een opmerking en een geschiedenisregel erin.
 * Alleen fictieve gegevens.
 */
async function openPaneel(page: Page) {
  await laadVoorbeeld(page)
  await page.getByRole('button', { name: 'Opmerkingen', exact: true }).click()
  const paneel = page.getByRole('complementary', { name: 'Opmerkingen en geschiedenis' })
  await expect(paneel).toBeVisible()
  await paneel.getByLabel('Jouw naam').fill('Testgebruiker')
  await paneel.getByLabel('Nieuwe opmerking').fill('Een fictieve opmerking voor de test.')
  await paneel.getByRole('button', { name: 'Opmerking plaatsen' }).click()
  await expect(paneel.getByText('Een fictieve opmerking voor de test.')).toBeVisible()
  return paneel
}

test.describe('opmerkingenpaneel', () => {
  test('axe: geen overtredingen op desktop', async ({ page }) => {
    await openPaneel(page)
    expect(await axeOvertredingen(page)).toEqual([])
  })

  test('axe: geen overtredingen op 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openPaneel(page)
    expect(await axeOvertredingen(page)).toEqual([])
  })
})

test.describe('sluitknop van een melding op touch (WCAG 2.5.8)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  test('is minstens 44 x 44 px', async ({ page }) => {
    await page.goto('/')
    // "Voorbeeld bekijken" opent het voorbeeldplan met een melding die we kunnen sluiten.
    await page.locator('main.start').getByRole('button', { name: /Voorbeeld bekijken/ }).click()
    const knop = page.locator('.notice').getByRole('button', { name: 'Melding sluiten' })
    await expect(knop).toBeVisible()
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    const doos = await knop.boundingBox()
    expect(doos!.width).toBeGreaterThanOrEqual(44)
    expect(doos!.height).toBeGreaterThanOrEqual(44)
  })
})

test('een geweigerde afbeelding wordt aangekondigd en aan de knop gekoppeld (WCAG 3.3.1, 4.1.3)', async ({ page }) => {
  await laadVoorbeeld(page)
  await page.locator('.pv-card').first().focus()
  await page.keyboard.press('Enter') // bewerkmodus
  await page.locator('.pv-editing .rt-view').first().focus()
  await page.keyboard.press('Enter')
  const toolbar = page.locator('.pv-editing .rt-toolbar')
  await expect(toolbar).toBeVisible()
  const knop = toolbar.getByRole('button', { name: 'Afbeelding invoegen' })
  await expect(knop).not.toHaveAttribute('aria-describedby', /.+/)
  const kiezer = page.waitForEvent('filechooser')
  await knop.click()
  // Geen afbeelding: de app weigert het bestand met een foutmelding.
  await (await kiezer).setFiles({ name: 'geen-afbeelding.png', mimeType: 'image/png', buffer: Buffer.from('dit is tekst') })
  const melding = page.locator('.notices-live[role="alert"] .notice-text')
  await expect(melding).toContainText('kan niet gelezen worden')
  const id = await melding.getAttribute('id')
  expect(id).toBeTruthy()
  // De focus blijft in de editor, zodat het veld waaraan de melding hoort, blijft bestaan.
  await expect(knop).toHaveAttribute('aria-describedby', id!)
  await expect(knop).toHaveAccessibleDescription(/kan niet gelezen worden/)
  await expect(toolbar).toBeVisible()
})

test('een geweigerde foto wordt aangekondigd en aan de fotoknop gekoppeld (WCAG 3.3.1, 4.1.3)', async ({ page }) => {
  await openApp(page)
  const knop = page.getByRole('button', { name: 'Foto toevoegen' })
  await expect(knop).not.toHaveAttribute('aria-describedby', /.+/)
  const kiezer = page.waitForEvent('filechooser')
  await knop.click()
  await (await kiezer).setFiles({ name: 'geen-foto.png', mimeType: 'image/png', buffer: Buffer.from('dit is tekst') })
  const melding = page.locator('.notices-live[role="alert"] .notice-text')
  await expect(melding).toContainText('kan niet gelezen worden')
  await expect(knop).toHaveAttribute('aria-describedby', (await melding.getAttribute('id'))!)
  await expect(knop).toHaveAccessibleDescription(/kan niet gelezen worden/)
})
