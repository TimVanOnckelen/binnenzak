import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openApp } from './app'

/*
 * #159: de weergaven Boom en Tabel (docs/specs/weergaven.md §4 en §6.1). axe draait lokaal in de
 * testbrowser; er gaat niets naar een server. Alleen het fictieve voorbeeldplan.
 */

const telefoon = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }

async function laadVoorbeeld(page: Page) {
  await openApp(page)
  await page.getByRole('button', { name: 'Bestand' }).click()
  await page.getByRole('menuitem', { name: 'Voorbeeldplan laden' }).click()
  await expect(page.locator('.pv-card').first()).toBeVisible()
}

const kies = async (page: Page, weergave: 'Boom' | 'Tabel') => {
  await page.getByRole('group', { name: 'Toon het plan als' }).getByRole('button', { name: weergave, exact: true }).click()
  await expect(page.locator(weergave === 'Boom' ? '.boom' : '.tabel')).toBeVisible()
}

const axeOvertredingen = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
}

const paginaBreedte = (page: Page) => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, venster: window.innerWidth }))

for (const weergave of ['Boom', 'Tabel'] as const) {
  test.describe(`${weergave} op desktop`, () => {
    for (const kleur of ['light', 'dark'] as const) {
      test(`axe: geen overtredingen in het ${kleur === 'light' ? 'lichte' : 'donkere'} thema`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: kleur })
        await laadVoorbeeld(page)
        await kies(page, weergave)
        expect(await axeOvertredingen(page)).toEqual([])
      })
    }
  })

  test.describe(`${weergave} op een smartphone, 360 px`, () => {
    test.use(telefoon)

    test('geen horizontale scrollbalk op de pagina', async ({ page }) => {
      await laadVoorbeeld(page)
      await kies(page, weergave)
      const b = await paginaBreedte(page)
      expect(b.scroll).toBeLessThanOrEqual(b.venster)
    })

    test('axe: geen overtredingen in licht en donker', async ({ page }) => {
      await laadVoorbeeld(page)
      await kies(page, weergave)
      expect(await axeOvertredingen(page)).toEqual([])
      await page.emulateMedia({ colorScheme: 'dark' })
      expect(await axeOvertredingen(page)).toEqual([])
    })
  })
}

test.describe('Tabel: scrollvlak op 360 px', () => {
  test.use(telefoon)

  test('het scrollvlak is met Tab te bereiken en scrolt zelf horizontaal', async ({ page }) => {
    await laadVoorbeeld(page)
    await kies(page, 'Tabel')
    const vlak = page.getByRole('region', { name: /Overzicht van het plan van/ })
    await expect(vlak).toHaveAttribute('tabindex', '0')
    expect(await vlak.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    // Met alleen het toetsenbord bereikbaar: Tab vanaf het begin van de pagina komt bij het vlak.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    for (let i = 0; i < 60 && !(await vlak.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(vlak).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => vlak.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    const b = await paginaBreedte(page)
    expect(b.scroll).toBeLessThanOrEqual(b.venster)
  })
})
