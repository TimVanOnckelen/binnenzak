import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/*
 * #222: de matrix-editor in een echte browser. Geen horizontale scroll vanaf 360 px, tikdoelen van minstens
 * 44 px, axe zonder overtredingen in licht en donker (ook met een open menu), en slepen met de muis.
 * Het voorbeeldplan is fictief; er is geen verkeer buiten de eigen origin.
 */

const nl = JSON.parse(readFileSync(new URL('../src/i18n/nl-BE.json', import.meta.url), 'utf8')) as Record<string, string>

async function openVoorbeeld(page: Page) {
  await page.goto('/signaleringsplan/')
  await page.getByRole('button', { name: nl['start.voorbeeld']! }).click()
  await expect(page.locator('.matrix')).toBeVisible()
}

const axeOvertredingen = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)

for (const breedte of [360, 1280]) {
  for (const schema of ['light', 'dark'] as const) {
    test.describe(`matrix op ${breedte} px, ${schema}`, () => {
      test.use({ viewport: { width: breedte, height: 900 }, colorScheme: schema })

      test('geen horizontale scroll en axe zonder overtredingen, ook met een open menu', async ({ page }) => {
        await openVoorbeeld(page)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
        expect(await axeOvertredingen(page)).toEqual([])
        await page.getByRole('button', { name: nl['menu.bestand']! }).click()
        expect(await axeOvertredingen(page)).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
      })

      test('zichtbare knoppen in de editor en de menubalk zijn minstens 44 px', async ({ page }) => {
        await openVoorbeeld(page)
        await page.getByRole('button', { name: nl['menu.bestand']! }).click()
        const te_klein = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.menubalk button, .plan-editor .btn-klein, .plan-editor .sleep-handvat-fase')]
            .filter((el) => el.getClientRects().length > 0)
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
            .map(({ el, r }) => `${el.className} ${el.getAttribute('aria-label') ?? el.textContent} ${Math.round(r.width)}x${Math.round(r.height)}`),
        )
        expect(te_klein).toEqual([])
      })
    })
  }
}

test.describe('slepen met de muis', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test('een item naar een andere cel slepen toont de landingsplek en verhuist het', async ({ page }) => {
    await openVoorbeeld(page)
    const eerste = page.locator('[data-cel][data-lijst="signalen"]').first()
    const voor = await eerste.locator('[data-item-id]').count()
    expect(voor).toBeGreaterThan(0)
    const doel = page.locator('[data-cel][data-lijst="doen"]').first()
    const doenVoor = await doel.locator('[data-item-id]').count()
    const greep = eerste.locator('[data-item-id] .sleep-handvat').first()
    const g = (await greep.boundingBox())!
    const d = (await doel.boundingBox())!
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
    await page.mouse.down()
    await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 8 })
    await expect(page.locator('.drop-plek')).toHaveCount(1)
    await page.mouse.up()
    await expect(eerste.locator('[data-item-id]')).toHaveCount(voor - 1)
    await expect(doel.locator('[data-item-id]')).toHaveCount(doenVoor + 1)
  })
})
