import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { metKoppen } from '../src/import/fixtures.testkit'

/*
 * #189: toegankelijkheid (WCAG 2.2 AA, B-09) over elk scherm van Signaleringsplan, in licht en donker
 * thema: startscherm, matrix, menu's, afdrukpaneel, PDF-paneel, presentatie, opmerkingenpaneel,
 * technisch overzicht en importvoorstel. axe draait lokaal in de testbrowser; er gaat niets naar een
 * server. Daarnaast: met `prefers-reduced-motion: reduce` duurt geen animatie of overgang langer dan
 * 200 ms (B-06/B-09). Alleen fictieve gegevens (het voorbeeldplan en een fictief Word-bestand).
 */

const nl = JSON.parse(readFileSync(new URL('../src/i18n/nl-BE.json', import.meta.url), 'utf8')) as Record<string, string>
const naam = (sleutel: string) => nl[sleutel]!

const axeOvertredingen = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`,
  )

async function openVoorbeeld(page: Page) {
  await page.goto('/signaleringsplan/')
  await page.getByRole('button', { name: naam('start.voorbeeld') }).click()
  await expect(page.locator('.matrix')).toBeVisible()
}

async function kiesMenu(page: Page, menu: string, item: string) {
  await page.getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('button', { name: item }).first().click()
}

for (const schema of ['light', 'dark'] as const) {
  test.describe(`axe, ${schema} thema`, () => {
    test.use({ colorScheme: schema, viewport: { width: 1280, height: 900 } })

    test('startscherm', async ({ page }) => {
      await page.goto('/signaleringsplan/')
      await expect(page.getByRole('button', { name: naam('start.voorbeeld') })).toBeVisible()
      expect(await axeOvertredingen(page)).toEqual([])
    })

    test('afdrukpaneel', async ({ page }) => {
      await openVoorbeeld(page)
      await kiesMenu(page, naam('menu.weergave'), naam('app.afdrukken'))
      await expect(page.getByText(naam('afdruk.papier'), { exact: true }).first()).toBeVisible()
      expect(await axeOvertredingen(page)).toEqual([])
    })

    test('PDF-paneel', async ({ page }) => {
      await openVoorbeeld(page)
      await kiesMenu(page, naam('menu.weergave'), naam('app.pdf'))
      await expect(page.getByRole('button', { name: naam('pdf.maken') })).toBeVisible()
      expect(await axeOvertredingen(page)).toEqual([])
    })

    test('presentatie', async ({ page }) => {
      await openVoorbeeld(page)
      await kiesMenu(page, naam('menu.weergave'), naam('presentatie.start'))
      await expect(page.getByRole('button', { name: naam('presentatie.stoppen') })).toBeVisible()
      expect(await axeOvertredingen(page)).toEqual([])
    })

    test('opmerkingenpaneel', async ({ page }) => {
      await openVoorbeeld(page)
      await kiesMenu(page, naam('menu.bewerken'), naam('app.opmerkingen'))
      await expect(page.getByRole('complementary')).toBeVisible()
      expect(await axeOvertredingen(page)).toEqual([])
    })

    test('technisch overzicht', async ({ page }) => {
      await openVoorbeeld(page)
      await page.getByRole('button', { name: naam('menu.hulp'), exact: true }).click()
      await page.getByRole('button', { name: naam('info.openen') }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      expect(await axeOvertredingen(page)).toEqual([])
    })

    test('importvoorstel uit Word', async ({ page }) => {
      await page.goto('/signaleringsplan/')
      await page.locator('input[type="file"]').setInputFiles({
        name: 'fictief.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: Buffer.from(await metKoppen()),
      })
      await expect(page.getByRole('dialog', { name: naam('import.titel') })).toBeVisible()
      expect(await axeOvertredingen(page)).toEqual([])
    })
  })
}

/** Geeft alle animaties en overgangen die met reduced motion nog langer dan 200 ms duren. */
async function langeBewegingen(page: Page) {
  return await page.evaluate(() => {
    const seconden = (s: string) => s.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 0.001 : 1))
    const fout: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>('*')) {
      const cs = getComputedStyle(el)
      for (const [naam, dur, delay] of [
        ['transition', cs.transitionDuration, cs.transitionDelay],
        ['animation', cs.animationDuration, cs.animationDelay],
      ] as const) {
        const d = seconden(dur)
        const v = seconden(delay)
        d.forEach((x, i) => {
          if (x + (v[i % v.length] ?? 0) > 0.2) fout.push(`${naam} ${el.tagName}.${el.className} ${dur}`)
        })
      }
    }
    for (const a of document.getAnimations()) {
      const t = a.effect?.getComputedTiming()
      if (t && typeof t.endTime === 'number' && t.endTime > 200) fout.push(`animatie ${t.endTime} ms`)
    }
    return fout
  })
}

test.describe('prefers-reduced-motion: reduce', () => {
  test.use({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } })

  test('geen animatie of overgang langer dan 200 ms', async ({ page }) => {
    await openVoorbeeld(page)
    await kiesMenu(page, naam('menu.weergave'), naam('app.afdrukken'))
    expect(await langeBewegingen(page)).toEqual([])
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto')
  })

  test('ook niet in de presentatie, het info-venster en bij een melding', async ({ page }) => {
    await openVoorbeeld(page)
    // De melding "voorbeeld" staat na het laden van het voorbeeldplan op de pagina.
    await expect(page.getByText(naam('voorbeeld.melding'))).toBeVisible()
    expect(await langeBewegingen(page)).toEqual([])

    await page.getByRole('button', { name: naam('menu.hulp'), exact: true }).click()
    await page.getByRole('button', { name: naam('info.openen') }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    expect(await langeBewegingen(page)).toEqual([])
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    await kiesMenu(page, naam('menu.weergave'), naam('presentatie.start'))
    await expect(page.getByRole('button', { name: naam('presentatie.stoppen') })).toBeVisible()
    expect(await langeBewegingen(page)).toEqual([])
    await page.keyboard.press('ArrowRight')
    expect(await langeBewegingen(page)).toEqual([])
  })
})
